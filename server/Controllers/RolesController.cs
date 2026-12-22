using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using System.Data;
using Server.Core.Data;
using Server.Core.Domain;
using Server.Helpers;
using Server.Services;

namespace Server.Controllers;

[Authorize(Policy = "DepartmentSettings")]
[Route("api/admin/roles")]
public sealed class RolesController : ApiControllerBase
{
    private readonly AppDbContext _db;
    private readonly AdminRolesService _adminRolesService;
    private readonly AdminDirectoryDataService _directoryDataService;
    private readonly IUserService _userService;
    private readonly DepartmentSettingsAccessService _settingsAccess;

    public RolesController(
        AppDbContext db,
        AdminRolesService adminRolesService,
        AdminDirectoryDataService directoryDataService,
        IUserService userService,
        DepartmentSettingsAccessService settingsAccess)
    {
        _db = db;
        _adminRolesService = adminRolesService;
        _directoryDataService = directoryDataService;
        _userService = userService;
        _settingsAccess = settingsAccess;
    }

    [HttpGet]
    public async Task<IActionResult> GetRolesAsync(CancellationToken cancellationToken)
    {
        var response = await _adminRolesService.GetRolesAsync(cancellationToken);
        var scope = await _settingsAccess.GetScopeAsync(User, cancellationToken);
        if (scope.IsAdmin)
        {
            return Ok(response);
        }

        var departmentCodes = await _db.Departments
            .Where(department => department.ClusterId.HasValue && scope.ClusterIds.Contains(department.ClusterId.Value))
            .Select(department => department.DepartmentCode)
            .ToListAsync(cancellationToken);
        var allowedDepartments = departmentCodes.ToHashSet(StringComparer.OrdinalIgnoreCase);
        return Ok(response with
        {
            Assignments = response.Assignments.Where(assignment => assignment.Type == "chair" &&
                assignment.TargetId != null && allowedDepartments.Contains(assignment.TargetId)).ToList(),
            Departments = response.Departments.Where(department => allowedDepartments.Contains(department.Id)).ToList(),
            Clusters = [],
            Users = [],
        });
    }

    [Authorize(Policy = "AdminOnly")]
    [HttpGet("admin-candidates")]
    public async Task<IActionResult> SearchAdminCandidatesAsync([FromQuery] string? query, CancellationToken cancellationToken)
    {
        return Ok(await _adminRolesService.SearchAdminCandidatesAsync(query, cancellationToken));
    }

    [HttpGet("candidates")]
    public async Task<IActionResult> SearchCandidatesAsync([FromQuery] string? query, [FromQuery] string? role, CancellationToken cancellationToken)
    {
        if (role != "admin" && role != "cao" && role != "chair")
        {
            return ValidationProblem("Select a valid role.");
        }
        if (role != "chair" && !DepartmentSettingsAccessService.IsAdmin(User))
        {
            return Forbid();
        }
        var scope = await _settingsAccess.GetScopeAsync(User, cancellationToken);
        if (!scope.IsAdmin && scope.ClusterIds.Count == 0)
        {
            return Forbid();
        }
        return Ok(await _adminRolesService.SearchRoleCandidatesAsync(query, role == "chair", cancellationToken));
    }

    [Authorize(Policy = "AdminOnly")]
    [HttpPost("admins")]
    public async Task<IActionResult> AddAdminAsync([FromBody] AddAdminRequest request, CancellationToken cancellationToken)
    {
        var iamId = request.IamId?.Trim();
        if (string.IsNullOrWhiteSpace(iamId))
        {
            return ValidationProblem("IAM ID is required.");
        }

        var isEligibleForAdminAssignment = await _directoryDataService.DirectoryUserExistsAsync(iamId, cancellationToken);
        if (!isEligibleForAdminAssignment)
        {
            return ValidationProblem("Selected user must be a current directory user.");
        }

        var createdByAppUserId = await GetAuthenticatedAppUserId(cancellationToken);
        if (createdByAppUserId == null)
        {
            return ValidationProblem("The authenticated admin must have an AppUser row before role assignments can be updated.");
        }

        _db.AppAdminAssignments.Add(new AppAdminAssignment
        {
            CreatedByAppUserId = createdByAppUserId.Value,
            CreatedUtc = DateTime.UtcNow,
            IamId = iamId,
        });

        try
        {
            await _db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException ex) when (IsDuplicateKey(ex))
        {
            return Conflict("That user is already an application admin.");
        }

        return NoContent();
    }

    [Authorize(Policy = "AdminOnly")]
    [HttpPost("caos")]
    public async Task<IActionResult> AddCaoAsync([FromBody] AddCaoRequest request, CancellationToken cancellationToken)
    {
        var validationResult = await ValidateImmediateAssignmentAsync(
            iamId: request.IamId,
            cancellationToken: cancellationToken);
        if (validationResult.Error != null)
        {
            return validationResult.Error;
        }

        var cluster = await _db.Clusters.FirstOrDefaultAsync(
            item => item.Id == request.ClusterId,
            cancellationToken);
        if (cluster == null)
        {
            return ValidationProblem("Selected cluster does not exist.");
        }

        if (!cluster.IsActive)
        {
            return ValidationProblem("Selected cluster is inactive.");
        }

        await using var transaction = _db.Database.IsRelational()
            ? await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken)
            : null;
        var currentAssignments = await _db.ClusterCaoAssignments
            .Where(assignment => assignment.ClusterId == request.ClusterId && assignment.ClosedUtc == null &&
                assignment.EffectiveStartDate <= validationResult.StartDate!.Value &&
                (!assignment.EffectiveEndDateExclusive.HasValue || assignment.EffectiveEndDateExclusive.Value > validationResult.StartDate.Value))
            .ToListAsync(cancellationToken);
        if (currentAssignments.Count == 1 && string.Equals(currentAssignments[0].IamId.Trim(), validationResult.IamId, StringComparison.OrdinalIgnoreCase))
        {
            return NoContent();
        }
        foreach (var assignment in currentAssignments)
        {
            AdminRolesService.CloseClusterCaoAssignment(assignment, validationResult.CreatedByAppUserId, DateTime.UtcNow, validationResult.StartDate!.Value);
        }

        _db.ClusterCaoAssignments.Add(new ClusterCaoAssignment
        {
            ClusterId = request.ClusterId,
            CreatedByAppUserId = validationResult.CreatedByAppUserId!.Value,
            CreatedUtc = DateTime.UtcNow,
            EffectiveStartDate = validationResult.StartDate!.Value,
            IamId = validationResult.IamId!,
        });

        await _db.SaveChangesAsync(cancellationToken);
        if (transaction != null)
        {
            await transaction.CommitAsync(cancellationToken);
        }
        return NoContent();
    }

    [HttpPost("chairs")]
    public async Task<IActionResult> AddChairAsync([FromBody] AddChairRequest request, CancellationToken cancellationToken)
    {
        var requestedDepartmentCode = request.DepartmentCode?.Trim().ToUpperInvariant() ?? string.Empty;
        if (!await _settingsAccess.CanManageDepartmentAsync(User, requestedDepartmentCode, cancellationToken))
        {
            return Forbid();
        }
        var validationResult = await ValidateImmediateAssignmentAsync(
            iamId: request.IamId,
            cancellationToken: cancellationToken);
        if (validationResult.Error != null)
        {
            return validationResult.Error;
        }

        var departmentCode = request.DepartmentCode?.Trim().ToUpperInvariant();
        var department = await _db.Departments.FirstOrDefaultAsync(
            item => item.DepartmentCode == departmentCode,
            cancellationToken);
        if (string.IsNullOrWhiteSpace(departmentCode) || department == null)
        {
            return ValidationProblem("Selected department does not exist.");
        }

        if (!department.IsActive)
        {
            return ValidationProblem("Selected department is inactive.");
        }

        var isEligibleChair = await _directoryDataService.IsEligibleChairAsync(
            validationResult.IamId!,
            cancellationToken);
        if (!isEligibleChair)
        {
            return ValidationProblem("Selected chair must be an employee and faculty member in People.");
        }

        await using var transaction = _db.Database.IsRelational()
            ? await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken)
            : null;
        var currentAssignments = await _db.DepartmentChairAssignments
            .Where(assignment => assignment.DepartmentCode == departmentCode && assignment.ClosedUtc == null &&
                assignment.EffectiveStartDate <= validationResult.StartDate!.Value &&
                (!assignment.EffectiveEndDateExclusive.HasValue || assignment.EffectiveEndDateExclusive.Value > validationResult.StartDate.Value))
            .ToListAsync(cancellationToken);
        if (currentAssignments.Count == 1 && string.Equals(currentAssignments[0].IamId.Trim(), validationResult.IamId, StringComparison.OrdinalIgnoreCase))
        {
            return NoContent();
        }
        foreach (var assignment in currentAssignments)
        {
            AdminRolesService.CloseDepartmentChairAssignment(assignment, validationResult.CreatedByAppUserId, DateTime.UtcNow, validationResult.StartDate!.Value);
        }

        _db.DepartmentChairAssignments.Add(new DepartmentChairAssignment
        {
            CreatedByAppUserId = validationResult.CreatedByAppUserId!.Value,
            CreatedUtc = DateTime.UtcNow,
            DepartmentCode = departmentCode,
            EffectiveStartDate = validationResult.StartDate!.Value,
            IamId = validationResult.IamId!,
        });

        await _db.SaveChangesAsync(cancellationToken);
        if (transaction != null)
        {
            await transaction.CommitAsync(cancellationToken);
        }
        return NoContent();
    }

    [Authorize(Policy = "AdminOnly")]
    [HttpDelete("admins/{id:int}")]
    public async Task<IActionResult> RemoveAdminAsync(int id, CancellationToken cancellationToken)
    {
        await using var transaction = _db.Database.IsRelational()
            ? await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken)
            : null;
        var assignment = await _db.AppAdminAssignments.FirstOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (assignment == null)
        {
            return NotFound();
        }

        var isActiveAssignment = await _directoryDataService.DirectoryUserExistsAsync(
            assignment.IamId,
            cancellationToken);
        var activeAdminCount = await (
            from adminAssignment in _db.AppAdminAssignments
            join person in _db.People on adminAssignment.IamId equals person.IamId
            where person.IsEmployee == true
            select adminAssignment.Id).CountAsync(cancellationToken);
        if (isActiveAssignment && activeAdminCount <= 1)
        {
            return Conflict("At least one application administrator must remain assigned.");
        }

        _db.AppAdminAssignments.Remove(assignment);
        await _db.SaveChangesAsync(cancellationToken);
        if (transaction != null)
        {
            await transaction.CommitAsync(cancellationToken);
        }
        return NoContent();
    }

    [Authorize(Policy = "AdminOnly")]
    [HttpDelete("caos/{id:int}")]
    public async Task<IActionResult> RemoveCaoAsync(int id, CancellationToken cancellationToken)
    {
        var assignment = await _db.ClusterCaoAssignments.FirstOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (assignment == null)
        {
            return NotFound();
        }

        if (assignment.ClosedUtc != null)
        {
            return NoContent();
        }

        return await CloseAssignmentAsync(
            assignment,
            AdminRolesService.CloseClusterCaoAssignment,
            cancellationToken);
    }

    [HttpDelete("chairs/{id:int}")]
    public async Task<IActionResult> RemoveChairAsync(int id, CancellationToken cancellationToken)
    {
        var assignment = await _db.DepartmentChairAssignments.FirstOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (assignment == null)
        {
            return NotFound();
        }

        if (!await _settingsAccess.CanManageDepartmentAsync(User, assignment.DepartmentCode, cancellationToken))
        {
            return Forbid();
        }

        if (assignment.ClosedUtc != null)
        {
            return NoContent();
        }

        return await CloseAssignmentAsync(
            assignment,
            AdminRolesService.CloseDepartmentChairAssignment,
            cancellationToken);
    }

    private async Task<IActionResult> CloseAssignmentAsync<TAssignment>(
        TAssignment assignment,
        Action<TAssignment, int?, DateTime, DateOnly> closeAssignment,
        CancellationToken cancellationToken)
    {
        var closedByAppUserId = await GetAuthenticatedAppUserId(cancellationToken);
        if (closedByAppUserId == null)
        {
            return ValidationProblem("The authenticated admin must have an AppUser row before role assignments can be updated.");
        }

        var now = DateTime.UtcNow;
        closeAssignment(assignment, closedByAppUserId.Value, now, DateOnly.FromDateTime(now));

        await _db.SaveChangesAsync(cancellationToken);
        return NoContent();
    }

    private async Task<ImmediateAssignmentValidationResult> ValidateImmediateAssignmentAsync(
        string? iamId,
        CancellationToken cancellationToken)
    {
        var trimmedIamId = iamId?.Trim();
        if (string.IsNullOrWhiteSpace(trimmedIamId))
        {
            return ImmediateAssignmentValidationResult.WithError(ValidationProblem("IAM ID is required."));
        }

        var directoryUserExists = await _directoryDataService.DirectoryUserExistsAsync(trimmedIamId, cancellationToken);
        if (!directoryUserExists)
        {
            return ImmediateAssignmentValidationResult.WithError(
                ValidationProblem("Selected user must be a current directory user."));
        }

        var createdByAppUserId = await GetAuthenticatedAppUserId(cancellationToken);
        if (createdByAppUserId == null)
        {
            return ImmediateAssignmentValidationResult.WithError(ValidationProblem("The authenticated admin must have an AppUser row before role assignments can be updated."));
        }

        return new ImmediateAssignmentValidationResult(
            trimmedIamId,
            DateOnly.FromDateTime(DateTime.UtcNow),
            createdByAppUserId,
            null);
    }

    private async Task<int?> GetAuthenticatedAppUserId(CancellationToken cancellationToken)
    {
        if (!User.TryGetUserId(out var userId) || !Guid.TryParse(userId, out var entraObjectId))
        {
            return null;
        }

        var appUserId = await _db.AppUsers
            .AsNoTracking()
            .Where(user => user.EntraObjectId == entraObjectId)
            .Select(user => (int?)user.Id)
            .FirstOrDefaultAsync(cancellationToken);

        if (appUserId != null)
        {
            return appUserId;
        }

        await _userService.EnsureUserProfileAsync(
            User,
            recordSignIn: false,
            cancellationToken: cancellationToken);

        return await _db.AppUsers
            .AsNoTracking()
            .Where(user => user.EntraObjectId == entraObjectId)
            .Select(user => (int?)user.Id)
            .FirstOrDefaultAsync(cancellationToken);
    }

    private static bool IsDuplicateKey(DbUpdateException exception)
    {
        return exception.InnerException is SqlException sqlException &&
               (sqlException.Number == 2601 || sqlException.Number == 2627);
    }

    public sealed record AddAdminRequest(string? IamId);
    public sealed record AddCaoRequest(int ClusterId, string? IamId);
    public sealed record AddChairRequest(string? DepartmentCode, string? IamId);
    private sealed record ImmediateAssignmentValidationResult(
        string? IamId,
        DateOnly? StartDate,
        int? CreatedByAppUserId,
        IActionResult? Error)
    {
        public static ImmediateAssignmentValidationResult WithError(IActionResult error)
        {
            return new ImmediateAssignmentValidationResult(null, null, null, error);
        }
    }
}
