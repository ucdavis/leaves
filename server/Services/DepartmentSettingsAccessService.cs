using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using Server.Core.Data;
using Server.Helpers;

namespace Server.Services;

public sealed class DepartmentSettingsAccessService(AppDbContext db)
{
    public static bool IsAdmin(ClaimsPrincipal principal) => principal.IsInRole("Admin");

    public async Task<DepartmentSettingsScope> GetScopeAsync(
        ClaimsPrincipal principal,
        CancellationToken cancellationToken)
    {
        if (IsAdmin(principal))
        {
            return new DepartmentSettingsScope(true, new HashSet<int>());
        }

        if (!principal.IsInRole("CAO") || !principal.TryGetUserId(out var userId) ||
            !Guid.TryParse(userId, out var objectId))
        {
            return new DepartmentSettingsScope(false, new HashSet<int>());
        }

        // Check current assignments on each request so expired or revoked access cannot linger in a cookie.
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var clusterIds = await (
            from assignment in db.ClusterCaoAssignments.AsNoTracking()
            join user in db.AppUsers.AsNoTracking() on assignment.IamId equals user.IamId
            join person in db.People on assignment.IamId equals person.IamId
            where user.EntraObjectId == objectId && person.IsEmployee == true && assignment.ClosedUtc == null &&
                  assignment.EffectiveStartDate <= today &&
                  (!assignment.EffectiveEndDateExclusive.HasValue || today < assignment.EffectiveEndDateExclusive.Value)
            select assignment.ClusterId)
            .Distinct()
            .ToListAsync(cancellationToken);

        return new DepartmentSettingsScope(false, clusterIds.ToHashSet());
    }

    public async Task<bool> CanManageDepartmentAsync(
        ClaimsPrincipal principal,
        string departmentCode,
        CancellationToken cancellationToken)
    {
        var scope = await GetScopeAsync(principal, cancellationToken);
        return scope.IsAdmin || await db.Departments.AnyAsync(
            department => department.DepartmentCode == departmentCode && department.ClusterId.HasValue &&
                          scope.ClusterIds.Contains(department.ClusterId.Value), cancellationToken);
    }
}

public sealed record DepartmentSettingsScope(bool IsAdmin, IReadOnlySet<int> ClusterIds)
{
    private bool ContainsCluster(string? clusterId) =>
        int.TryParse(clusterId, out var id) && ClusterIds.Contains(id);

    public AdminDepartmentsResponse Filter(AdminDepartmentsResponse response)
    {
        if (IsAdmin)
        {
            return response;
        }

        var departments = response.Departments.Where(department => ContainsCluster(department.ClusterId)).ToList();
        var departmentIds = departments.Select(department => department.Id).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var clusters = response.Clusters.Where(cluster => ContainsCluster(cluster.Id)).ToList();
        var caoIds = clusters.SelectMany(cluster => cluster.CaoUserIds ?? (cluster.CaoUserId == null ? [] : new[] { cluster.CaoUserId })).ToHashSet(StringComparer.OrdinalIgnoreCase);
        return response with
        {
            Clusters = clusters,
            Departments = departments,
            FacultyUsers = response.FacultyUsers.Where(user => user.DepartmentId != null && departmentIds.Contains(user.DepartmentId)).ToList(),
            CaoUsers = response.CaoUsers.Where(user => caoIds.Contains(user.Id)).ToList(),
        };
    }

    public AdminFacultyResponse Filter(AdminFacultyResponse response)
    {
        if (IsAdmin)
        {
            return response;
        }

        var departments = response.Departments.Where(department => ContainsCluster(department.ClusterId)).ToList();
        var departmentIds = departments.Select(department => department.Id).ToHashSet(StringComparer.OrdinalIgnoreCase);
        return response with
        {
            Departments = departments,
            FacultyUsers = response.FacultyUsers.Where(user => user.DepartmentId != null && departmentIds.Contains(user.DepartmentId)).ToList(),
        };
    }
}
