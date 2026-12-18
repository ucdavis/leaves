using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Server.Core.Data;
using Server.Core.Domain;
using Server.Core.Notification;
using Server.Services;

namespace Server.Controllers;

[Authorize(Policy = "DepartmentSettings")]
// Preserve existing API URLs for both admin and CAO clients.
[Route("api/admin")]
public sealed class DepartmentSettingsController : DepartmentControllerBase
{
    private readonly AdminDirectoryService _adminDirectoryService;
    private readonly ILeaveRequestNotificationQueue _notificationQueue;
    private readonly IEmailDeliveryWakeSignal _emailDeliveryWakeSignal;
    private readonly DepartmentSettingsAccessService _settingsAccess;

    public DepartmentSettingsController(
        AppDbContext db,
        AdminDirectoryDataService adminDirectoryDataService,
        AdminDirectoryService adminDirectoryService,
        ILeaveRequestNotificationQueue notificationQueue,
        IEmailDeliveryWakeSignal emailDeliveryWakeSignal,
        IUserService userService,
        DepartmentSettingsAccessService settingsAccess)
        : base(db, adminDirectoryDataService, userService)
    {
        _adminDirectoryService = adminDirectoryService;
        _notificationQueue = notificationQueue;
        _emailDeliveryWakeSignal = emailDeliveryWakeSignal;
        _settingsAccess = settingsAccess;
    }

    [HttpGet("faculty")]
    public async Task<IActionResult> GetFaculty(CancellationToken cancellationToken)
    {
        var scope = await _settingsAccess.GetScopeAsync(User, cancellationToken);
        return Ok(scope.Filter(await _adminDirectoryService.GetFacultyAsync(cancellationToken)));
    }

    [HttpGet("departments")]
    public async Task<IActionResult> GetDepartmentsAsync(CancellationToken cancellationToken)
    {
        var scope = await _settingsAccess.GetScopeAsync(User, cancellationToken);
        return Ok(scope.Filter(await _adminDirectoryService.GetDepartmentsAsync(cancellationToken)));
    }

    [HttpPatch("departments/{departmentCode}")]
    public async Task<IActionResult> UpdateDepartment(string departmentCode, [FromBody] UpdateDepartmentRequest request, CancellationToken cancellationToken)
    {
        if (!await _settingsAccess.CanManageDepartmentAsync(User, departmentCode, cancellationToken))
        {
            return Forbid();
        }

        if (!DepartmentSettingsAccessService.IsAdmin(User) && (request.Name != null || request.ClusterIdSet || request.ClusterId.HasValue))
        {
            return Forbid();
        }

        var department = await _db.Departments.FirstOrDefaultAsync(
            item => item.DepartmentCode == departmentCode,
            cancellationToken);

        if (department == null)
        {
            return NotFound();
        }

        if (!string.IsNullOrWhiteSpace(request.Name))
        {
            var name = request.Name.Trim();
            if (name.Length > DepartmentNameMaxLength)
            {
                return ValidationProblem($"Department name must be {DepartmentNameMaxLength} characters or fewer.");
            }

            var duplicateNameExists = await HasActiveDepartmentWithNameAsync(
                name,
                department.DepartmentCode,
                cancellationToken: cancellationToken);
            if (duplicateNameExists)
            {
                return Conflict("An active department with that name already exists.");
            }

            department.DepartmentName = name;
        }

        if (request.ClusterIdSet)
        {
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

            department.ClusterId = request.ClusterId;
        }

        var approvedPendingRequests = false;
        if (!string.IsNullOrWhiteSpace(request.ApprovalMode))
        {
            if (!TryGetWorkflowMode(request.ApprovalMode, defaultToAuto: false, out var workflowMode))
            {
                return ValidationProblem("Approval mode must be auto or approval.");
            }

            var pendingRequestCount = await _db.LeaveRequests.CountAsync(
                leaveRequest =>
                    leaveRequest.ReportingDepartmentCodeSnapshot == department.DepartmentCode &&
                    leaveRequest.Status == LeaveRequestStatus.PendingApproval,
                cancellationToken);
            if (department.WorkflowMode == WorkflowMode.ApprovalRequired &&
                workflowMode == WorkflowMode.DirectSubmission &&
                pendingRequestCount > 0 &&
                !request.ApprovePendingRequests)
            {
                return Conflict($"Switching to Auto-approve will approve all {pendingRequestCount} pending requests for this department. Confirm the change before saving.");
            }

            AppUser? actor = null;
            if (workflowMode == WorkflowMode.DirectSubmission && pendingRequestCount > 0)
            {
                actor = await GetAuthenticatedAppUserAsync(cancellationToken);
                if (actor == null)
                {
                    return ValidationProblem("The authenticated user must have an AppUser row before pending requests can be approved.");
                }
            }

            var now = DateTime.UtcNow;
            approvedPendingRequests = await ApplyWorkflowModeToPendingRequestsAsync(
                department,
                workflowMode,
                actor,
                now,
                cancellationToken);
        }

        if (request.ChairUserIdSet)
        {
            var chairUpdateResult = await UpdateDepartmentChairAssignmentAsync(
                department.DepartmentCode,
                request.ChairUserId,
                cancellationToken);
            if (chairUpdateResult != null)
            {
                return chairUpdateResult;
            }
        }

        department.UpdatedUtc = DateTime.UtcNow;
        await _db.SaveChangesAsync(cancellationToken);

        if (approvedPendingRequests)
        {
            _emailDeliveryWakeSignal.Signal();
        }

        return NoContent();
    }

    [HttpPost("departments/{departmentCode}/routing-emails")]
    public async Task<IActionResult> AddRoutingEmail(string departmentCode, [FromBody] UpsertRoutingEmailRequest request, CancellationToken cancellationToken)
    {
        if (!await _settingsAccess.CanManageDepartmentAsync(User, departmentCode, cancellationToken))
        {
            return Forbid();
        }

        var department = await _db.Departments.FirstOrDefaultAsync(
            item => item.DepartmentCode == departmentCode,
            cancellationToken);

        if (department == null || !department.IsActive)
        {
            return NotFound();
        }

        var email = request.Address?.Trim();
        if (string.IsNullOrWhiteSpace(email))
        {
            return ValidationProblem("Email address is required.");
        }

        var existing = await _db.DepartmentEmailRoutings.FirstOrDefaultAsync(
            item => item.DepartmentCode == departmentCode && item.ToEmail == email,
            cancellationToken);

        if (existing == null)
        {
            var adminUserId = await GetAuthenticatedAppUserId(cancellationToken);
            if (adminUserId == null)
            {
                return ValidationProblem("The authenticated user must have an AppUser row before routing emails can be updated.");
            }

            existing = new DepartmentEmailRouting
            {
                DepartmentCode = departmentCode,
                IsActive = true,
                ToEmail = email,
                UpdatedByAppUserId = adminUserId.Value,
                UpdatedUtc = DateTime.UtcNow,
            };

            _db.DepartmentEmailRoutings.Add(existing);
        }
        else
        {
            existing.IsActive = true;
            existing.UpdatedUtc = DateTime.UtcNow;
        }

        try
        {
            await _db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException ex) when (IsDuplicateDepartmentRoutingEmail(ex))
        {
            return Conflict("That routing email already exists for this department.");
        }

        return NoContent();
    }

    [HttpDelete("departments/{departmentCode}/routing-emails/{id:int}")]
    public async Task<IActionResult> RemoveRoutingEmail(string departmentCode, int id, CancellationToken cancellationToken)
    {
        if (!await _settingsAccess.CanManageDepartmentAsync(User, departmentCode, cancellationToken))
        {
            return Forbid();
        }

        var routing = await _db.DepartmentEmailRoutings.FirstOrDefaultAsync(
            item => item.Id == id && item.DepartmentCode == departmentCode,
            cancellationToken);

        if (routing == null)
        {
            return NotFound();
        }

        _db.DepartmentEmailRoutings.Remove(routing);
        await _db.SaveChangesAsync(cancellationToken);
        return NoContent();
    }

    private async Task<bool> ApplyWorkflowModeToPendingRequestsAsync(
        Department department,
        WorkflowMode workflowMode,
        AppUser? actor,
        DateTime nowUtc,
        CancellationToken cancellationToken)
    {
        var pendingRequests = await _db.LeaveRequests
            .Where(request =>
                request.ReportingDepartmentCodeSnapshot == department.DepartmentCode &&
                request.Status == LeaveRequestStatus.PendingApproval)
            .ToListAsync(cancellationToken);

        department.WorkflowMode = workflowMode;
        foreach (var request in pendingRequests)
        {
            request.WorkflowModeSnapshot = workflowMode;
            request.UpdatedUtc = nowUtc;
        }

        if (workflowMode != WorkflowMode.DirectSubmission || pendingRequests.Count == 0)
        {
            return false;
        }

        if (actor == null)
        {
            throw new InvalidOperationException("An AppUser actor is required to approve pending leave requests.");
        }

        var requesterIds = pendingRequests.Select(request => request.AppUserId).Distinct().ToArray();
        var requesters = await _db.AppUsers
            .Where(user => requesterIds.Contains(user.Id))
            .ToDictionaryAsync(user => user.Id, cancellationToken);

        foreach (var request in pendingRequests)
        {
            if (!requesters.TryGetValue(request.AppUserId, out var requester))
            {
                continue;
            }

            request.Status = LeaveRequestStatus.Approved;
            _db.LeaveRequestActions.Add(new LeaveRequestAction
            {
                LeaveRequestId = request.Id,
                ActionType = LeaveRequestActionType.Approved,
                ActorAppUserId = actor.Id,
                ActorIamId = actor.IamId,
                ActionAt = nowUtc,
                Comment = "Approved because the department approval mode changed to Auto-approve.",
                ReasonCode = LeaveRequestActionReasonCodes.AutoApprovedAfterWorkflowChange,
                IsSelfAction = false,
            });
            await _notificationQueue.QueueDecisionAsync(request, requester, cancellationToken);
        }

        return true;
    }

    private static bool IsDuplicateDepartmentRoutingEmail(DbUpdateException exception)
    {
        return exception.InnerException is SqlException sqlException &&
               (sqlException.Number == 2601 || sqlException.Number == 2627);
    }

    [HttpGet("departments/{departmentCode}/pending-request-count")]
    public async Task<IActionResult> GetPendingRequestCount(
        string departmentCode,
        CancellationToken cancellationToken)
    {
        if (!await _settingsAccess.CanManageDepartmentAsync(User, departmentCode, cancellationToken))
        {
            return Forbid();
        }

        var departmentExists = await _db.Departments.AnyAsync(
            department => department.DepartmentCode == departmentCode,
            cancellationToken);
        if (!departmentExists)
        {
            return NotFound();
        }

        var pendingRequestCount = await _db.LeaveRequests.CountAsync(
            request =>
                request.ReportingDepartmentCodeSnapshot == departmentCode &&
                request.Status == LeaveRequestStatus.PendingApproval,
            cancellationToken);
        return Ok(new { pendingRequestCount });
    }

    public sealed record UpdateDepartmentRequest(string? Name, int? ClusterId, bool ClusterIdSet, string? ApprovalMode, bool ApprovePendingRequests, string? ChairUserId, bool ChairUserIdSet);
    public sealed record UpsertRoutingEmailRequest(string? Address);
}
