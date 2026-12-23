using Microsoft.EntityFrameworkCore;
using Server.Core.Data;
using Server.Core.Domain;
using Server.Helpers;
using Server.Services;

namespace Server.Controllers;

public abstract class DepartmentControllerBase(
    AppDbContext db,
    IUserService userService) : ApiControllerBase
{
    protected const int DepartmentNameMaxLength = 100;
    protected readonly AppDbContext _db = db;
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

}
