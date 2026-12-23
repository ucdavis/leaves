using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Server.Core.Data;
using Server.Core.Domain;
using Server.Services;

namespace Server.Controllers;

[Authorize(Policy = "AdminOnly")]
[Route("api/admin/departments")]
public sealed class AdminDepartmentsController : DepartmentControllerBase
{
    private const int ClusterNameMaxLength = 100;
    private const int DepartmentCodeMaxLength = 10;
    private const string InactiveDepartmentCodeConflictCode = "inactive_department_code";
    private readonly AdminDirectoryService _adminDirectoryService;
    private readonly DepartmentNotificationOptions _departmentNotificationOptions;

    public AdminDepartmentsController(
        AppDbContext db,
        AdminDirectoryService adminDirectoryService,
        IOptions<DepartmentNotificationOptions> departmentNotificationOptions,
        IUserService userService)
        : base(db, userService)
    {
        _adminDirectoryService = adminDirectoryService;
        _departmentNotificationOptions = departmentNotificationOptions.Value;
    }

    [HttpGet("cao-candidates")]
    public async Task<IActionResult> SearchCaoCandidatesAsync([FromQuery] string? query, CancellationToken cancellationToken)
    {
        return Ok(await _adminDirectoryService.SearchCaoCandidatesAsync(query, cancellationToken));
    }

    [HttpPost("clusters")]
    public async Task<IActionResult> CreateCluster([FromBody] CreateClusterRequest request, CancellationToken cancellationToken)
    {
        var name = request.Name?.Trim();
        if (string.IsNullOrWhiteSpace(name))
        {
            return ValidationProblem("Cluster name is required.");
        }

        if (name.Length > ClusterNameMaxLength)
        {
            return ValidationProblem($"Cluster name must be {ClusterNameMaxLength} characters or fewer.");
        }

        var duplicateExists = await _db.Clusters.AnyAsync(
            cluster => cluster.IsActive && cluster.ClusterName == name,
            cancellationToken);
        if (duplicateExists)
        {
            return Conflict("A cluster with that name already exists.");
        }

        var now = DateTime.UtcNow;
        var createdByAppUserId = await GetAuthenticatedAppUserId(cancellationToken);

        _db.Clusters.Add(new Cluster
        {
            ClusterName = name,
            CreatedByAppUserId = createdByAppUserId,
            CreatedUtc = now,
            IsActive = true,
            UpdatedUtc = now,
        });

        await _db.SaveChangesAsync(cancellationToken);
        return NoContent();
    }

    [HttpPatch("clusters/{clusterId:int}")]
    public async Task<IActionResult> UpdateCluster(int clusterId, [FromBody] UpdateClusterRequest request, CancellationToken cancellationToken)
    {
        var cluster = await _db.Clusters.FirstOrDefaultAsync(
            item => item.Id == clusterId,
            cancellationToken);

        if (cluster == null || !cluster.IsActive)
        {
            return NotFound();
        }

        if (!string.IsNullOrWhiteSpace(request.Name))
        {
            var name = request.Name.Trim();
            if (name.Length > ClusterNameMaxLength)
            {
                return ValidationProblem($"Cluster name must be {ClusterNameMaxLength} characters or fewer.");
            }

            var duplicateExists = await _db.Clusters.AnyAsync(
                item => item.Id != clusterId && item.IsActive && item.ClusterName == name,
                cancellationToken);
            if (duplicateExists)
            {
                return Conflict("A cluster with that name already exists.");
            }

            cluster.ClusterName = name;
        }

        cluster.UpdatedUtc = DateTime.UtcNow;
        await _db.SaveChangesAsync(cancellationToken);
        return NoContent();
    }

    [HttpDelete("clusters/{clusterId:int}")]
    public async Task<IActionResult> DeleteCluster(int clusterId, CancellationToken cancellationToken)
    {
        var cluster = await _db.Clusters
            .FirstOrDefaultAsync(item => item.Id == clusterId, cancellationToken);

        if (cluster == null)
        {
            return NotFound();
        }

        var caoUpdateResult = await CloseClusterCaoAssignmentsAsync(cluster.Id, cancellationToken);
        if (caoUpdateResult != null)
        {
            return caoUpdateResult;
        }

        // Detach inactive departments too, so reactivating them cannot restore a stale cluster link.
        var departments = await _db.Departments.IgnoreQueryFilters()
            .Where(department => department.ClusterId == clusterId)
            .ToListAsync(cancellationToken);
        var now = DateTime.UtcNow;
        foreach (var department in departments)
        {
            department.ClusterId = null;
            department.UpdatedUtc = now;
        }

        cluster.IsActive = false;
        cluster.UpdatedUtc = now;

        await _db.SaveChangesAsync(cancellationToken);
        return NoContent();
    }

    [HttpPost]
    public async Task<IActionResult> CreateDepartment([FromBody] CreateDepartmentRequest request, CancellationToken cancellationToken)
    {
        var departmentCode = request.Code?.Trim().ToUpperInvariant();
        if (string.IsNullOrWhiteSpace(departmentCode))
        {
            return ValidationProblem("Department code is required.");
        }

        if (departmentCode.Length > DepartmentCodeMaxLength)
        {
            return ValidationProblem($"Department code must be {DepartmentCodeMaxLength} characters or fewer.");
        }

        if (!departmentCode.All(character => char.IsLetterOrDigit(character) || character == '_' || character == '-'))
        {
            return ValidationProblem("Department code must use only letters, numbers, underscores, or hyphens.");
        }

        var departmentName = request.Name?.Trim();
        if (string.IsNullOrWhiteSpace(departmentName))
        {
            return ValidationProblem("Department name is required.");
        }

        if (departmentName.Length > DepartmentNameMaxLength)
        {
            return ValidationProblem($"Department name must be {DepartmentNameMaxLength} characters or fewer.");
        }

        var duplicateNameExists = await HasActiveDepartmentWithNameAsync(
            departmentName,
            excludedDepartmentCode: null,
            cancellationToken: cancellationToken);
        if (duplicateNameExists)
        {
            return Conflict("An active department with that name already exists.");
        }

        if (request.ClusterId.HasValue)
        {
            var cluster = await _db.Clusters.FirstOrDefaultAsync(
                item => item.Id == request.ClusterId.Value,
                cancellationToken);
            if (cluster == null || !cluster.IsActive)
            {
                return ValidationProblem("Selected cluster does not exist.");
            }
        }

        var existingDepartment = await _db.Departments
            .IgnoreQueryFilters()
            .AsNoTracking()
            .FirstOrDefaultAsync(
                department => department.DepartmentCode == departmentCode,
                cancellationToken);
        if (existingDepartment != null)
        {
            if (!existingDepartment.IsActive)
            {
                return Conflict(new InactiveDepartmentCodeConflictResponse(
                    InactiveDepartmentCodeConflictCode,
                    "This code is associated with a de-activated department. Contact support to request reactivation."));
            }

            return Conflict("A department with that code already exists.");
        }

        if (!TryGetWorkflowMode(request.ApprovalMode, defaultToAuto: true, out var workflowMode))
        {
            return ValidationProblem("Approval mode must be auto or approval.");
        }

        var adminUserId = await GetAuthenticatedAppUserId(cancellationToken);
        if (adminUserId == null)
        {
            return ValidationProblem("The authenticated admin must have an AppUser row before departments can be created.");
        }

        var now = DateTime.UtcNow;
        _db.Departments.Add(new Department
        {
            ClusterId = request.ClusterId,
            CreatedUtc = now,
            DepartmentCode = departmentCode,
            DepartmentName = departmentName,
            IsActive = true,
            UpdatedUtc = now,
            WorkflowMode = workflowMode,
        });
        _db.DepartmentEmailRoutings.Add(new DepartmentEmailRouting
        {
            DepartmentCode = departmentCode,
            IsActive = true,
            ToEmail = _departmentNotificationOptions.DefaultRoutingEmail,
            UpdatedByAppUserId = adminUserId.Value,
            UpdatedUtc = now,
        });

        await _db.SaveChangesAsync(cancellationToken);
        return NoContent();
    }

    [HttpDelete("{departmentCode}")]
    public async Task<IActionResult> DeleteDepartment(string departmentCode, CancellationToken cancellationToken)
    {
        var department = await _db.Departments
            .FirstOrDefaultAsync(item => item.DepartmentCode == departmentCode, cancellationToken);

        if (department == null || !department.IsActive)
        {
            return NotFound();
        }

        var adminUserId = await GetAuthenticatedAppUserId(cancellationToken);
        if (adminUserId == null)
        {
            return ValidationProblem("The authenticated admin must have an AppUser row before departments can be deactivated.");
        }

        var now = DateTime.UtcNow;
        var today = DateOnly.FromDateTime(now);
        // Deactivation closes current chair access while preserving assignment history.
        var chairAssignments = await _db.DepartmentChairAssignments
            .Where(assignment => assignment.DepartmentCode == departmentCode && assignment.ClosedUtc == null &&
                assignment.EffectiveStartDate <= today &&
                (!assignment.EffectiveEndDateExclusive.HasValue || assignment.EffectiveEndDateExclusive.Value > today))
            .ToListAsync(cancellationToken);
        foreach (var assignment in chairAssignments)
        {
            AdminRolesService.CloseDepartmentChairAssignment(assignment, adminUserId.Value, now, today);
        }

        department.IsActive = false;
        department.UpdatedUtc = DateTime.UtcNow;

        await _db.SaveChangesAsync(cancellationToken);
        return NoContent();
    }

    private async Task<IActionResult?> CloseClusterCaoAssignmentsAsync(
        int clusterId,
        CancellationToken cancellationToken)
    {
        var adminUserId = await GetAuthenticatedAppUserId(cancellationToken);
        if (adminUserId == null)
        {
            return ValidationProblem("The authenticated admin must have an AppUser row before cluster CAOs can be updated.");
        }

        var now = DateTime.UtcNow;
        var today = DateOnly.FromDateTime(now);
        var currentAssignments = await _db.ClusterCaoAssignments
            .Where(item => item.ClusterId == clusterId &&
                           item.ClosedUtc == null &&
                           item.EffectiveStartDate <= today &&
                           (!item.EffectiveEndDateExclusive.HasValue || item.EffectiveEndDateExclusive.Value > today))
            .OrderByDescending(item => item.EffectiveStartDate)
            .ThenByDescending(item => item.Id)
            .ToListAsync(cancellationToken);

        foreach (var assignment in currentAssignments)
        {
            AdminRolesService.CloseClusterCaoAssignment(assignment, adminUserId.Value, now, today);
        }
        return null;
    }

    public sealed record CreateClusterRequest(string? Name);
    public sealed record UpdateClusterRequest(string? Name);
    public sealed record CreateDepartmentRequest(string? ApprovalMode, int? ClusterId, string? Code, string? Name);
    public sealed record InactiveDepartmentCodeConflictResponse(string Code, string Message);
}
