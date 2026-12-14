using System.Security.Claims;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Server.Core.Data;
using Server.Core.Domain;
using Server.Core.Notification;
using Server.Services;

namespace Server.Tests.Services;

public class FacultyDashboardServiceTests
{
    [Theory]
    [InlineData("DEPT", false)]
    [InlineData("OTHER", true)]
    public async Task Nonaccruing_chair_can_view_only_assigned_department_faculty(string targetDepartment, bool forbidden)
    {
        using var db = new FacultyViewTestContext(new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase($"FacultyView_{Guid.NewGuid():N}").Options);
        var chair = new AppUser { IamId = "chair", EntraObjectId = Guid.NewGuid() };
        db.AppUsers.Add(chair);
        db.Departments.AddRange(
            new Department { DepartmentCode = "DEPT", DepartmentName = "Department" },
            new Department { DepartmentCode = "OTHER", DepartmentName = "Other Department" });
        db.DepartmentChairAssignments.Add(new DepartmentChairAssignment
        {
            IamId = chair.IamId, DepartmentCode = "DEPT", CreatedByAppUserId = 1,
            EffectiveStartDate = DateOnly.FromDateTime(DateTime.UtcNow),
        });
        db.Set<CurrentFacultyWithAccrual>().Add(new CurrentFacultyWithAccrual
        {
            IamId = "faculty", DisplayName = "Faculty", IsFaculty = true,
            ResolvedReportingDepartmentCode = targetDepartment,
        });
        await db.SaveChangesAsync();
        var principal = new ClaimsPrincipal(new ClaimsIdentity([
            new Claim(ClaimTypes.NameIdentifier, chair.EntraObjectId.ToString()),
            new Claim(ClaimTypes.Role, "Chair"),
        ], "Test"));

        var result = await CreateService(db).GetDashboardForViewerAsync(principal, "faculty", default);

        result.IsForbidden.Should().Be(forbidden);
        if (!forbidden)
        {
            result.Dashboard.Should().NotBeNull();
        }
        db.EmployeeAccrualBalances.Should().BeEmpty();
    }

    [Theory]
    [MemberData(nameof(VacationAvailabilityCases))]
    public void Vacation_availability_uses_FY_job_codes_or_a_positive_current_vacation_balance(
        string? jobCodeDescription,
        string balanceType,
        decimal balanceHours,
        bool expected)
    {
        var employee = new CurrentFacultyWithAccrual
        {
            IamId = "faculty",
            JobCodeDescription = jobCodeDescription,
        };
        var balances = new[]
        {
            new CurrentFacultyAccrualBalance
            {
                EmployeeId = "12345678",
                IamId = "faculty",
                TypeLabel = balanceType,
                CalculatedBal = balanceHours,
                ApproachingMax = "N",
            },
        };

        FacultyDashboardService.IsVacationAvailable(employee, balances).Should().Be(expected);
    }

    public static IEnumerable<object?[]> VacationAvailabilityCases =>
    [
        ["Fiscal Year FY appointment", "Vacation", 0m, true],
        ["Academic Year appointment", "Sick Leave", 80m, false],
        ["Academic Year appointment", "Vacation", 12m, true],
        ["Academic Year appointment", "Vacation", 0m, false],
    ];

    [Fact]
    public async Task Submission_without_current_faculty_reports_eligibility_and_creates_no_request()
    {
        using var db = TestDbContextFactory.CreateInMemory();
        var user = new AppUser { IamId = "1234567890", EntraObjectId = Guid.NewGuid() };
        var leaveType = new LeaveType { LeaveTypeKey = "Vacation", DisplayName = "Vacation" };
        db.AppUsers.Add(user);
        db.LeaveTypes.Add(leaveType);
        await db.SaveChangesAsync();
        var principal = new ClaimsPrincipal(new ClaimsIdentity([
            new Claim(ClaimTypes.NameIdentifier, user.EntraObjectId.ToString()!),
            new Claim(ClaimTypes.Role, "Faculty"),
        ], "Test"));
        var service = new FacultyDashboardService(
            db,
            new LeaveRequestNotificationQueue(db, NullLogger<LeaveRequestNotificationQueue>.Instance),
            new EmailDeliveryWakeSignal(),
            NullLogger<FacultyDashboardService>.Instance);
        var date = new DateOnly(2026, 10, 1);

        var result = await service.CreateLeaveRequestAsync(principal,
            new CreateFacultyLeaveRequest(leaveType.Id, null, date, date, 8, null, null), default);

        result.Succeeded.Should().BeFalse();
        result.MissingUser.Should().BeFalse();
        result.Errors.Should().ContainSingle().Which.Key.Should().Be("faculty");
        result.Errors["faculty"].Should().Equal("Only current faculty with accrual records can submit leave requests.");
        db.LeaveRequests.Should().BeEmpty();
    }

    [Fact]
    public async Task Submission_rejects_more_than_24_hours_per_selected_leave_day()
    {
        using var db = TestDbContextFactory.CreateInMemory();
        var user = new AppUser { IamId = "1234567890", EntraObjectId = Guid.NewGuid() };
        var leaveType = new LeaveType { LeaveTypeKey = "Vacation", DisplayName = "Vacation" };
        db.AppUsers.Add(user);
        db.LeaveTypes.Add(leaveType);
        await db.SaveChangesAsync();
        var date = new DateOnly(2026, 10, 1);

        var result = await CreateService(db).CreateLeaveRequestAsync(
            CreatePrincipal(user),
            new CreateFacultyLeaveRequest(leaveType.Id, null, date, date, 25, null, null),
            default);

        result.Succeeded.Should().BeFalse();
        result.Errors.Should().ContainSingle().Which.Key.Should().Be("totalHours");
        result.Errors["totalHours"].Should().Equal("Hours must be 24 or fewer per leave day.");
    }

    [Fact]
    public async Task Submission_allows_more_than_240_total_hours_when_each_selected_day_is_at_most_24_hours()
    {
        using var db = TestDbContextFactory.CreateInMemory();
        var user = new AppUser { IamId = "1234567890", EntraObjectId = Guid.NewGuid() };
        var leaveType = new LeaveType { LeaveTypeKey = "Vacation", DisplayName = "Vacation" };
        db.AppUsers.Add(user);
        db.LeaveTypes.Add(leaveType);
        await db.SaveChangesAsync();

        var result = await CreateService(db).CreateLeaveRequestAsync(
            CreatePrincipal(user),
            new CreateFacultyLeaveRequest(
                leaveType.Id,
                null,
                new DateOnly(2026, 10, 1),
                new DateOnly(2026, 10, 31),
                744,
                null,
                null),
            default);

        result.Succeeded.Should().BeFalse();
        result.Errors.Should().ContainSingle().Which.Key.Should().Be("faculty");
    }

    [Fact]
    public async Task Overlap_check_uses_recorded_leave_days_and_falls_back_for_legacy_requests()
    {
        using var db = TestDbContextFactory.CreateInMemory();
        var selectedDate = new DateOnly(2026, 10, 3);
        var requestWithDays = new LeaveRequest
        {
            IamId = "faculty",
            ReportingDepartmentCodeSnapshot = "TEST",
            ReportingDepartmentNameSnapshot = "Test Department",
            StartDate = new DateOnly(2026, 10, 1),
            EndDate = new DateOnly(2026, 10, 5),
            Status = LeaveRequestStatus.Approved,
        };
        requestWithDays.Days.Add(new LeaveRequestDay
        {
            LeaveDate = new DateOnly(2026, 10, 2),
            Hours = 8,
        });
        db.LeaveRequests.Add(requestWithDays);
        await db.SaveChangesAsync();
        var service = CreateService(db);

        (await service.HasActiveOverlappingLeaveRequestAsync(
            "faculty", [selectedDate], CancellationToken.None)).Should().BeFalse();

        db.LeaveRequests.Add(new LeaveRequest
        {
            IamId = "faculty",
            ReportingDepartmentCodeSnapshot = "TEST",
            ReportingDepartmentNameSnapshot = "Test Department",
            StartDate = new DateOnly(2026, 10, 1),
            EndDate = new DateOnly(2026, 10, 5),
            Status = LeaveRequestStatus.Approved,
        });
        await db.SaveChangesAsync();

        (await service.HasActiveOverlappingLeaveRequestAsync(
            "faculty", [selectedDate], CancellationToken.None)).Should().BeTrue();
    }

    // Seed view results directly in memory; production keeps these entities keyless.
    private sealed class FacultyViewTestContext(DbContextOptions<AppDbContext> options) : AppDbContext(options)
    {
        protected override void OnModelCreating(ModelBuilder modelBuilder)
        {
            base.OnModelCreating(modelBuilder);
            modelBuilder.Entity<CurrentFacultyWithAccrual>().HasKey(faculty => faculty.IamId);
        }
    }

    private static FacultyDashboardService CreateService(AppDbContext db) => new(
        db,
        new LeaveRequestNotificationQueue(db, NullLogger<LeaveRequestNotificationQueue>.Instance),
        new EmailDeliveryWakeSignal(),
        NullLogger<FacultyDashboardService>.Instance);

    private static ClaimsPrincipal CreatePrincipal(AppUser user) => new(new ClaimsIdentity([
        new Claim(ClaimTypes.NameIdentifier, user.EntraObjectId.ToString()),
        new Claim(ClaimTypes.Role, "Faculty"),
    ], "Test"));
}
