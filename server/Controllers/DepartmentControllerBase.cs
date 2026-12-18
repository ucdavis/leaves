using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Server.Core.Data;
using Server.Core.Domain;
using Server.Helpers;
using Server.Services;

namespace Server.Controllers;

public abstract class DepartmentControllerBase(
    AppDbContext db,
    AdminDirectoryDataService adminDirectoryDataService,
    IUserService userService) : ApiControllerBase
{
    protected const int DepartmentNameMaxLength = 100;
    protected readonly AppDbContext _db = db;
    private readonly AdminDirectoryDataService _adminDirectoryDataService = adminDirectoryDataService;
    private readonly IUserService _userService = userService;

    protected async Task<int?> GetAuthenticatedAppUserId(CancellationToken cancellationToken) =>
        (await GetAuthenticatedAppUserAsync(cancellationToken))?.Id;

    protected async Task<AppUser?> GetAuthenticatedAppUserAsync(CancellationToken cancellationToken)
    {
        if (!User.TryGetUserId(out var userId) || !Guid.TryParse(userId, out var entraObjectId))
        {
            return null;
        }

        var appUser = await _db.AppUsers
            .FirstOrDefaultAsync(user => user.EntraObjectId == entraObjectId, cancellationToken);

        if (appUser != null)
        {
            return appUser;
        }

        await _userService.EnsureUserProfileAsync(
            User,
            recordSignIn: false,
            cancellationToken: cancellationToken);

        return await _db.AppUsers
            .FirstOrDefaultAsync(user => user.EntraObjectId == entraObjectId, cancellationToken);
    }

    protected Task<bool> HasActiveDepartmentWithNameAsync(
        string name,
        string? excludedDepartmentCode,
        CancellationToken cancellationToken)
    {
        var normalizedName = name.ToUpperInvariant();
        return _db.Departments
            .IgnoreQueryFilters()
            .AnyAsync(
                department =>
                    department.IsActive &&
                    department.DepartmentName.ToUpper() == normalizedName &&
                    (excludedDepartmentCode == null || department.DepartmentCode != excludedDepartmentCode),
                cancellationToken);
    }

    protected static bool TryGetWorkflowMode(
        string? approvalMode,
        bool defaultToAuto,
        out WorkflowMode workflowMode)
    {
        switch (approvalMode?.Trim().ToLowerInvariant())
        {
            case null:
            case "":
                workflowMode = defaultToAuto ? WorkflowMode.DirectSubmission : default;
                return defaultToAuto;
            case "approval":
                workflowMode = WorkflowMode.ApprovalRequired;
                return true;
            case "auto":
                workflowMode = WorkflowMode.DirectSubmission;
                return true;
            default:
                workflowMode = default;
                return false;
        }
    }

    protected async Task<IActionResult?> UpdateDepartmentChairAssignmentAsync(
        string departmentCode,
        string? chairUserId,
        CancellationToken cancellationToken)
    {
        var adminUserId = await GetAuthenticatedAppUserId(cancellationToken);
        if (adminUserId == null)
        {
            return ValidationProblem("The authenticated user must have an AppUser row before department chairs can be updated.");
        }

        var normalizedChairUserId = chairUserId?.Trim();
        var now = DateTime.UtcNow;
        var today = DateOnly.FromDateTime(now);
        var currentAssignment = await _db.DepartmentChairAssignments
            .Where(item => item.DepartmentCode == departmentCode &&
                           item.ClosedUtc == null &&
                           item.EffectiveStartDate <= today &&
                           (!item.EffectiveEndDateExclusive.HasValue || item.EffectiveEndDateExclusive.Value > today))
            .OrderByDescending(item => item.EffectiveStartDate)
            .ThenByDescending(item => item.Id)
            .FirstOrDefaultAsync(cancellationToken);

        if (string.IsNullOrWhiteSpace(normalizedChairUserId))
        {
            if (currentAssignment != null)
            {
                AdminRolesService.CloseDepartmentChairAssignment(currentAssignment, adminUserId.Value, now, today);
            }

            return null;
        }

        var isCurrentFacultyInDepartment = await _adminDirectoryDataService.IsCurrentFacultyInDepartmentAsync(
            normalizedChairUserId,
            departmentCode,
            cancellationToken);
        if (!isCurrentFacultyInDepartment)
        {
            return ValidationProblem("Selected chair must be a current faculty member in this department.");
        }

        if (currentAssignment != null &&
            string.Equals(currentAssignment.IamId, normalizedChairUserId, StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }

        var hasDuplicateActiveAssignment = await HasActiveDepartmentChairAssignmentAsync(
            departmentCode,
            normalizedChairUserId,
            today,
            cancellationToken,
            currentAssignment?.Id);
        if (hasDuplicateActiveAssignment)
        {
            return Conflict("That user already has an active department chair assignment for this department.");
        }

        if (currentAssignment != null)
        {
            AdminRolesService.CloseDepartmentChairAssignment(currentAssignment, adminUserId.Value, now, today);
        }

        _db.DepartmentChairAssignments.Add(new DepartmentChairAssignment
        {
            CreatedByAppUserId = adminUserId.Value,
            CreatedUtc = now,
            DepartmentCode = departmentCode,
            EffectiveStartDate = today,
            IamId = normalizedChairUserId,
        });

        return null;
    }

    private Task<bool> HasActiveDepartmentChairAssignmentAsync(
        string departmentCode,
        string iamId,
        DateOnly onDate,
        CancellationToken cancellationToken,
        int? excludeAssignmentId = null)
    {
        return _db.DepartmentChairAssignments.AnyAsync(
            assignment => assignment.DepartmentCode == departmentCode &&
                          assignment.ClosedUtc == null &&
                          assignment.IamId == iamId &&
                          assignment.EffectiveStartDate <= onDate &&
                          (!assignment.EffectiveEndDateExclusive.HasValue || assignment.EffectiveEndDateExclusive.Value > onDate) &&
                          (!excludeAssignmentId.HasValue || assignment.Id != excludeAssignmentId.Value),
            cancellationToken);
    }
}
