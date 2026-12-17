using System.Security.Claims;
using FluentAssertions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Server.Controllers;
using Server.Core.Data;
using Server.Core.Domain;
using Server.Core.Notification;
using Server.Services;

namespace Server.Tests.Controllers;

public class CaoDepartmentSettingsTests
{
    [Fact]
    public async Task Directory_reads_include_only_current_assigned_clusters_and_their_faculty_even_before_first_login()
    {
        using var db = CreateDatabase();
        var principal = Principal(db, "CAO");
        var controller = CreateController(db, principal);
        var response = (await controller.GetDepartmentsAsync(default)).Should().BeOfType<OkObjectResult>()
            .Which.Value.Should().BeOfType<AdminDepartmentsResponse>().Subject;
        response.Clusters.Select(cluster => cluster.Id).Should().BeEquivalentTo("1", "2");
        response.Departments.Select(department => department.Id).Should().BeEquivalentTo("D1", "D2");
        response.FacultyUsers.Select(user => user.Id).Should().BeEquivalentTo("faculty1", "faculty2");
        response.FacultyUsers.Should().OnlyContain(user => !user.HasAppUser);
        response.CaoUsers.Should().ContainSingle(user => user.Id == "cao");

        var directory = new AdminDirectoryService(new AdminDirectoryDataService(db));
        var facultyController = new AdminController(db, directory, null!, null!, new DepartmentSettingsAccessService(db))
        {
            ControllerContext = controller.ControllerContext,
        };
        var faculty = (await facultyController.GetFaculty(default)).Should().BeOfType<OkObjectResult>()
            .Which.Value.Should().BeOfType<AdminFacultyResponse>().Subject;
        faculty.Departments.Select(department => department.Id).Should().BeEquivalentTo("D1", "D2");
        faculty.FacultyUsers.Select(user => user.Id).Should().BeEquivalentTo("faculty1", "faculty2");
    }

    [Theory]
    [InlineData("D3")]
    [InlineData("D4")]
    [InlineData("D5")]
    [InlineData("D6")]
    [InlineData("D7")]
    [InlineData("D8")]
    [InlineData("UNASSIGNED")]
    public async Task Unassigned_foreign_future_expired_closed_and_inactive_clusters_cannot_be_changed(string department)
    {
        using var db = CreateDatabase();
        var controller = CreateController(db, Principal(db, "CAO"));
        (await controller.UpdateDepartment(department, Update(approvalMode: "auto"), default)).Should().BeOfType<ForbidResult>();
        (await controller.AddRoutingEmail(department, new("service@example.test"), default)).Should().BeOfType<ForbidResult>();
        (await controller.RemoveRoutingEmail(department, 1, default)).Should().BeOfType<ForbidResult>();
        (await controller.GetPendingRequestCount(department, default)).Should().BeOfType<ForbidResult>();
        db.DepartmentEmailRoutings.Should().BeEmpty();
        db.Departments.IgnoreQueryFilters().Should().OnlyContain(item => item.WorkflowMode == WorkflowMode.ApprovalRequired);
    }

    [Theory]
    [InlineData("Faculty")]
    [InlineData("Chair")]
    [InlineData("CAO")]
    public async Task An_unassigned_user_gets_no_scope_even_with_a_cao_role_or_someone_elses_iam_claim(string role)
    {
        using var db = CreateDatabase();
        var principal = new ClaimsPrincipal(new ClaimsIdentity([
            new Claim(ClaimTypes.NameIdentifier, Guid.NewGuid().ToString()),
            new Claim("ucdPersonIAMID", "cao"),
            new Claim(ClaimTypes.Role, role),
        ], "Test"));
        var service = new DepartmentSettingsAccessService(db);
        (await service.GetScopeAsync(principal, default)).ClusterIds.Should().BeEmpty();
        (await service.CanManageDepartmentAsync(principal, "D1", default)).Should().BeFalse();
    }

    [Fact]
    public async Task A_revoked_assignment_is_checked_again_on_the_next_request()
    {
        using var db = CreateDatabase();
        var principal = Principal(db, "CAO");
        var service = new DepartmentSettingsAccessService(db);
        (await service.CanManageDepartmentAsync(principal, "D1", default)).Should().BeTrue();
        db.ClusterCaoAssignments.Single(item => item.ClusterId == 1).ClosedUtc = DateTime.UtcNow;
        await db.SaveChangesAsync();
        (await service.CanManageDepartmentAsync(principal, "D1", default)).Should().BeFalse();
    }

    [Fact]
    public async Task Cao_can_assign_a_chair_and_add_and_remove_routing_addresses_in_their_department()
    {
        using var db = CreateDatabase();
        var controller = CreateController(db, Principal(db, "CAO"));
        (await controller.UpdateDepartment("D1", Update(chair: "faculty1"), default)).Should().BeOfType<NoContentResult>();
        db.DepartmentChairAssignments.Should().ContainSingle(item => item.IamId == "faculty1" && item.CreatedByAppUserId == 1);
        (await controller.UpdateDepartment("D1", Update(chair: "faculty3"), default)).Should().BeOfType<ObjectResult>()
            .Which.Value.Should().BeOfType<ValidationProblemDetails>();
        (await controller.AddRoutingEmail("D1", new("service@example.test"), default)).Should().BeOfType<NoContentResult>();
        var routing = db.DepartmentEmailRoutings.Single();
        routing.UpdatedByAppUserId.Should().Be(1);
        (await controller.RemoveRoutingEmail("D2", routing.Id, default)).Should().BeOfType<NotFoundResult>();
        db.DepartmentEmailRoutings.Should().ContainSingle();
        (await controller.RemoveRoutingEmail("D1", routing.Id, default)).Should().BeOfType<NoContentResult>();
        db.DepartmentEmailRoutings.Should().BeEmpty();
    }

    [Theory]
    [InlineData("Renamed", null, false)]
    [InlineData(null, 2, true)]
    [InlineData(null, null, true)]
    [InlineData(null, 2, false)]
    public async Task Cao_cannot_rename_or_move_departments_even_in_a_mixed_settings_update(string? name, int? clusterId, bool clusterIdSet)
    {
        using var db = CreateDatabase();
        var controller = CreateController(db, Principal(db, "CAO"));
        var request = new AdminDepartmentsController.UpdateDepartmentRequest(name, clusterId, clusterIdSet, "auto", false, null, false);
        (await controller.UpdateDepartment("D1", request, default)).Should().BeOfType<ForbidResult>();
        db.Departments.Single(item => item.DepartmentCode == "D1").WorkflowMode.Should().Be(WorkflowMode.ApprovalRequired);
    }

    [Fact]
    public async Task Combined_admin_cao_retains_global_access_and_can_rename_a_foreign_department()
    {
        using var db = CreateDatabase();
        var controller = CreateController(db, Principal(db, "Admin", "CAO"));
        var response = (await controller.GetDepartmentsAsync(default)).Should().BeOfType<OkObjectResult>()
            .Which.Value.Should().BeOfType<AdminDepartmentsResponse>().Subject;
        response.Departments.Should().Contain(item => item.Id == "D3");
        response.Departments.Should().Contain(item => item.Id == "UNASSIGNED");
        (await controller.UpdateDepartment("D3", new("Renamed", null, false, null, false, null, false), default))
            .Should().BeOfType<NoContentResult>();
    }

    [Theory]
    [InlineData(typeof(AdminDepartmentsController), nameof(AdminDepartmentsController.CreateCluster))]
    [InlineData(typeof(AdminDepartmentsController), nameof(AdminDepartmentsController.UpdateCluster))]
    [InlineData(typeof(AdminDepartmentsController), nameof(AdminDepartmentsController.DeleteCluster))]
    [InlineData(typeof(AdminDepartmentsController), nameof(AdminDepartmentsController.CreateDepartment))]
    [InlineData(typeof(AdminDepartmentsController), nameof(AdminDepartmentsController.DeleteDepartment))]
    [InlineData(typeof(AdminDepartmentsController), nameof(AdminDepartmentsController.SearchCaoCandidatesAsync))]
    [InlineData(typeof(AdminController), nameof(AdminController.GetStatus))]
    [InlineData(typeof(AdminController), nameof(AdminController.GetFacultyWithOverrides))]
    [InlineData(typeof(AdminController), nameof(AdminController.UpsertUserByIamId))]
    public void Privileged_endpoints_keep_the_admin_policy(Type controller, string action)
    {
        controller.GetMethod(action)!.GetCustomAttributes(typeof(AuthorizeAttribute), true)
            .Cast<AuthorizeAttribute>().Should().Contain(attribute => attribute.Policy == "AdminOnly");
    }

    private static AdminDepartmentsController.UpdateDepartmentRequest Update(string? approvalMode = null, string? chair = null) =>
        new(null, null, false, approvalMode, false, chair, chair != null);

    private static AdminDepartmentsController CreateController(AppDbContext db, ClaimsPrincipal principal) => new(
        db, new AdminDirectoryDataService(db), new AdminDirectoryService(new AdminDirectoryDataService(db)),
        new LeaveRequestNotificationQueue(db, NullLogger<LeaveRequestNotificationQueue>.Instance),
        new EmailDeliveryWakeSignal(), Options.Create(new DepartmentNotificationOptions()), null!, new DepartmentSettingsAccessService(db))
    {
        ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext { User = principal } },
    };

    private static ClaimsPrincipal Principal(AppDbContext db, params string[] roles) => new(new ClaimsIdentity(
        new[] { new Claim(ClaimTypes.NameIdentifier, db.AppUsers.Single().EntraObjectId.ToString()) }
            .Concat(roles.Select(role => new Claim(ClaimTypes.Role, role))), "Test"));

    private static FacultyViewTestContext CreateDatabase()
    {
        var db = new FacultyViewTestContext(new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase($"CaoSettings_{Guid.NewGuid():N}").Options);
        db.AppUsers.Add(new AppUser { Id = 1, IamId = "cao", EntraObjectId = Guid.NewGuid() });
        db.Set<Person>().Add(new Person { IamId = "cao", FullName = "Test CAO", IsEmployee = true });
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        for (var id = 1; id <= 8; id++)
        {
            db.Clusters.Add(new Cluster { Id = id, ClusterName = $"Cluster {id}", IsActive = id != 7 });
            db.Departments.Add(new Department
            {
                DepartmentCode = $"D{id}", DepartmentName = $"Department {id}", ClusterId = id,
                WorkflowMode = WorkflowMode.ApprovalRequired,
            });
            db.Set<CurrentFacultyWithAccrual>().Add(new CurrentFacultyWithAccrual
            {
                IamId = $"faculty{id}", DisplayName = $"Faculty {id}", ResolvedReportingDepartmentCode = $"D{id}",
            });
            if (id != 3 && id != 8)
            {
                db.ClusterCaoAssignments.Add(new ClusterCaoAssignment
                {
                    ClusterId = id, IamId = "cao", CreatedByAppUserId = 1,
                    EffectiveStartDate = id == 4 ? today.AddDays(1) : today.AddDays(-2),
                    EffectiveEndDateExclusive = id == 5 ? today : null,
                    ClosedUtc = id == 6 ? DateTime.UtcNow : null,
                });
            }
        }
        db.Departments.Add(new Department
        {
            DepartmentCode = "UNASSIGNED", DepartmentName = "Unassigned", WorkflowMode = WorkflowMode.ApprovalRequired,
        });
        db.SaveChanges();
        return db;
    }

    private sealed class FacultyViewTestContext(DbContextOptions<AppDbContext> options) : AppDbContext(options)
    {
        protected override void OnModelCreating(ModelBuilder modelBuilder)
        {
            base.OnModelCreating(modelBuilder);
            modelBuilder.Entity<CurrentFacultyWithAccrual>().HasKey(faculty => faculty.IamId);
        }
    }
}
