using System.Security.Claims;
using FluentAssertions;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using Server.Controllers;
using Server.Core.Data;
using Server.Core.Domain;
using Server.Services;

namespace Server.Tests.Controllers;

public class ManageRolesTests
{
    [Theory]
    [InlineData(true, true, true)]
    [InlineData(true, false, false)]
    [InlineData(true, null, false)]
    [InlineData(false, true, false)]
    [InlineData(null, true, false)]
    public async Task Chair_eligibility_uses_People_flags_without_accruals_or_department_membership(bool? employee, bool? faculty, bool expected)
    {
        using var db = CreateDatabase();
        db.Set<Person>().Add(new Person { IamId = "candidate", IsEmployee = employee, IsFaculty = faculty });
        await db.SaveChangesAsync();
        var controller = CreateController(db, "Admin");

        var result = await controller.AddChairAsync(new("D1", "candidate"), default);

        if (expected)
        {
            result.Should().BeOfType<NoContentResult>();
            db.DepartmentChairAssignments.Should().ContainSingle(item => item.IamId == "candidate");
        }
        else
        {
            result.Should().BeAssignableTo<ObjectResult>().Which.Value.Should().BeOfType<ValidationProblemDetails>();
            db.DepartmentChairAssignments.Should().BeEmpty();
        }
        db.EmployeeAccrualBalances.Should().BeEmpty();
        db.AppUsers.Should().ContainSingle();
    }

    [Fact]
    public async Task Cao_reads_only_chairs_and_departments_in_current_clusters()
    {
        using var db = CreateDatabase();
        db.AppAdminAssignments.Add(new AppAdminAssignment { IamId = "actor" });
        db.DepartmentChairAssignments.AddRange(
            Chair("D1", "first"), Chair("D2", "second"), Chair("D3", "third"));
        await db.SaveChangesAsync();

        var result = await CreateController(db, "CAO").GetRolesAsync(default);
        var response = result.Should().BeOfType<OkObjectResult>().Which.Value.Should().BeOfType<AdminRolesResponse>().Subject;

        response.Departments.Select(item => item.Id).Should().Equal("D1");
        response.Assignments.Should().ContainSingle(item => item.Type == "chair" && item.TargetId == "D1");
        response.Users.Should().BeEmpty();
        response.Clusters.Should().BeEmpty();
    }

    [Theory]
    [InlineData("D2")]
    [InlineData("D3")]
    public async Task Cao_cannot_assign_or_remove_chairs_outside_their_clusters(string department)
    {
        using var db = CreateDatabase();
        var foreign = Chair(department, "first");
        db.DepartmentChairAssignments.Add(foreign);
        await db.SaveChangesAsync();
        var controller = CreateController(db, "CAO");

        (await controller.AddChairAsync(new(department, "second"), default)).Should().BeOfType<ForbidResult>();
        (await controller.RemoveChairAsync(foreign.Id, default)).Should().BeOfType<ForbidResult>();
        db.DepartmentChairAssignments.Should().ContainSingle(item => item.ClosedUtc == null);
    }

    [Fact]
    public async Task Cao_can_add_multiple_chairs_and_remove_only_one_with_an_audit_history()
    {
        using var db = CreateDatabase();
        var old = Chair("D1", "first");
        db.DepartmentChairAssignments.Add(old);
        await db.SaveChangesAsync();
        var controller = CreateController(db, "CAO");

        (await controller.AddChairAsync(new("D1", "second"), default)).Should().BeOfType<NoContentResult>();
        old.ClosedUtc.Should().BeNull();
        old.ClosedByAppUserId.Should().BeNull();
        old.EffectiveEndDateExclusive.Should().BeNull();
        var current = db.DepartmentChairAssignments.Single(item => item.IamId == "second" && item.ClosedUtc == null);
        current.IamId.Should().Be("second");
        current.CreatedByAppUserId.Should().Be(1);
        (await controller.AddChairAsync(new("D1", "second"), default)).Should().BeOfType<NoContentResult>();
        db.DepartmentChairAssignments.Should().HaveCount(2);
        (await controller.RemoveChairAsync(current.Id, default)).Should().BeOfType<NoContentResult>();
        current.ClosedByAppUserId.Should().Be(1);
        old.ClosedUtc.Should().BeNull();
        var closedUtc = current.ClosedUtc;
        (await controller.RemoveChairAsync(current.Id, default)).Should().BeOfType<NoContentResult>();
        current.ClosedUtc.Should().Be(closedUtc);
    }

    [Fact]
    public async Task Admin_can_add_multiple_Caos_without_replacing_existing_assignments()
    {
        using var db = CreateDatabase();
        var old = db.ClusterCaoAssignments.Single();
        var controller = CreateController(db, "Admin");

        (await controller.AddCaoAsync(new(1, "first"), default)).Should().BeOfType<NoContentResult>();
        old.ClosedUtc.Should().BeNull();
        old.ClosedByAppUserId.Should().BeNull();
        db.ClusterCaoAssignments.Should().HaveCount(2);
        db.ClusterCaoAssignments.Should().ContainSingle(item => item.IamId == "first" && item.ClosedUtc == null);
        (await controller.AddCaoAsync(new(1, "first"), default)).Should().BeOfType<NoContentResult>();
        db.ClusterCaoAssignments.Should().HaveCount(2);
    }

    [Fact]
    public async Task All_chairs_and_Caos_are_retained_in_directory_displays_and_role_membership()
    {
        using var db = CreateDatabase();
        var controller = CreateController(db, "Admin");
        foreach (var iamId in new[] { "first", "second", "third" })
        {
            (await controller.AddChairAsync(new("D1", iamId), default)).Should().BeOfType<NoContentResult>();
            (await controller.AddCaoAsync(new(1, iamId), default)).Should().BeOfType<NoContentResult>();
        }
        (await controller.AddChairAsync(new("D1", "first"), default)).Should().BeOfType<NoContentResult>();
        (await controller.AddCaoAsync(new(1, "first"), default)).Should().BeOfType<NoContentResult>();
        db.DepartmentChairAssignments.Should().HaveCount(3).And.OnlyContain(item => item.ClosedUtc == null);
        db.ClusterCaoAssignments.Should().HaveCount(4).And.OnlyContain(item => item.ClosedUtc == null);
        var dataService = new AdminDirectoryDataService(db);
        var directory = await new AdminDirectoryService(dataService).GetDepartmentsAsync(default);
        directory.Departments.Single(item => item.Id == "D1").Chairs!.Select(item => item.IamId)
            .Should().BeEquivalentTo("first", "second", "third");
        directory.Departments.Single(item => item.Id == "D1").ChairName.Should().Contain("Faculty first").And.Contain("Faculty second").And.Contain("Faculty third");
        directory.Clusters.Single(item => item.Id == "1").CaoUserIds.Should().BeEquivalentTo("actor", "first", "second", "third");
        directory.CaoUsers.Select(item => item.Id).Should().BeEquivalentTo("actor", "first", "second", "third");
        var membership = await dataService.LoadCurrentRoleAssignmentIdsAsync(default);
        membership.ChairIamIds.Should().BeEquivalentTo("first", "second", "third");
        membership.CaoIamIds.Should().BeEquivalentTo("actor", "first", "second", "third");
        var removed = db.ClusterCaoAssignments.Single(item => item.IamId == "first");
        (await controller.RemoveCaoAsync(removed.Id, default)).Should().BeOfType<NoContentResult>();
        db.ClusterCaoAssignments.Count(item => item.ClosedUtc == null).Should().Be(3);
    }

    [Fact]
    public async Task Revoked_Cao_scope_is_rechecked_for_reads_searches_and_writes()
    {
        using var db = CreateDatabase();
        var controller = CreateController(db, "CAO");
        db.ClusterCaoAssignments.Single().ClosedUtc = DateTime.UtcNow;
        await db.SaveChangesAsync();

        var result = (await controller.GetRolesAsync(default)).Should().BeOfType<OkObjectResult>()
            .Which.Value.Should().BeOfType<AdminRolesResponse>().Subject;
        result.Departments.Should().BeEmpty();
        result.Assignments.Should().BeEmpty();
        (await controller.SearchCandidatesAsync("Faculty", "chair", default)).Should().BeOfType<ForbidResult>();
        (await controller.AddChairAsync(new("D1", "first"), default)).Should().BeOfType<ForbidResult>();
    }

    [Fact]
    public async Task Candidate_search_allows_other_role_holders_but_requires_employee_and_faculty_for_chairs()
    {
        using var db = CreateDatabase();
        db.Set<Person>().AddRange(
            new Person { IamId = "staff", FullName = "Faculty staff", IsEmployee = true, IsFaculty = false },
            new Person { IamId = "former", FullName = "Faculty former", IsEmployee = false, IsFaculty = true });
        db.AppAdminAssignments.Add(new AppAdminAssignment { IamId = "first" });
        await db.SaveChangesAsync();
        var controller = CreateController(db, "CAO");
        var result = (await controller.SearchCandidatesAsync("Faculty", "chair", default)).Should().BeOfType<OkObjectResult>()
            .Which.Value.Should().BeAssignableTo<IReadOnlyList<AdminRoleUserOption>>().Subject;
        result.Select(item => item.IamId).Should().BeEquivalentTo("first", "second", "third");
        (await controller.SearchCandidatesAsync("Faculty", "admin", default)).Should().BeOfType<ForbidResult>();
        (await controller.SearchCandidatesAsync("Faculty", "cao", default)).Should().BeOfType<ForbidResult>();
        (await controller.SearchCandidatesAsync("Faculty", "invalid", default)).Should().BeAssignableTo<ObjectResult>();

        var adminResult = (await CreateController(db, "Admin").SearchCandidatesAsync("Faculty", "cao", default))
            .Should().BeOfType<OkObjectResult>().Which.Value.Should().BeAssignableTo<IReadOnlyList<AdminRoleUserOption>>().Subject;
        adminResult.Select(item => item.IamId).Should().BeEquivalentTo("first", "second", "third", "staff");
    }

    private static DepartmentChairAssignment Chair(string department, string iamId) => new()
    {
        DepartmentCode = department, IamId = iamId, EffectiveStartDate = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(-1),
    };

    private static AppDbContext CreateDatabase()
    {
        var db = TestDbContextFactory.CreateInMemory();
        db.AppUsers.Add(new AppUser { Id = 1, IamId = "actor", EntraObjectId = Guid.NewGuid() });
        db.Set<Person>().Add(new Person { IamId = "actor", IsEmployee = true });
        foreach (var id in new[] { "first", "second", "third" })
        {
            db.Set<Person>().Add(new Person { IamId = id, FullName = $"Faculty {id}", IsEmployee = true, IsFaculty = true });
        }
        db.Clusters.AddRange(new Cluster { Id = 1, ClusterName = "Own cluster" }, new Cluster { Id = 2, ClusterName = "Foreign cluster" });
        db.Departments.AddRange(
            new Department { DepartmentCode = "D1", DepartmentName = "Own department", ClusterId = 1 },
            new Department { DepartmentCode = "D2", DepartmentName = "Foreign department", ClusterId = 2 },
            new Department { DepartmentCode = "D3", DepartmentName = "Unassigned department" });
        db.ClusterCaoAssignments.Add(new ClusterCaoAssignment
        {
            IamId = "actor", ClusterId = 1, EffectiveStartDate = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(-1),
        });
        db.SaveChanges();
        return db;
    }

    private static RolesController CreateController(AppDbContext db, string role) => new(
        db, new AdminRolesService(new AdminDirectoryDataService(db)), new AdminDirectoryDataService(db),
        new UserService(NullLogger<UserService>.Instance, db), new DepartmentSettingsAccessService(db))
    {
        ControllerContext = new ControllerContext
        {
            HttpContext = new DefaultHttpContext
            {
                User = new ClaimsPrincipal(new ClaimsIdentity([
                    new Claim(ClaimTypes.NameIdentifier, db.AppUsers.Single().EntraObjectId.ToString()),
                    new Claim(ClaimTypes.Role, role),
                ], "Test")),
            },
        },
    };
}
