using Microsoft.EntityFrameworkCore;
using Server.Core.Domain;

namespace Server.Core.Data;

public class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    public DbSet<AppUser> AppUsers => Set<AppUser>();
    public DbSet<AppAdminAssignment> AppAdminAssignments => Set<AppAdminAssignment>();
    public DbSet<Cluster> Clusters => Set<Cluster>();
    public DbSet<ClusterCaoAssignment> ClusterCaoAssignments => Set<ClusterCaoAssignment>();
    public IQueryable<CurrentFacultyAccrualBalance> CurrentFacultyAccrualBalances => Set<CurrentFacultyAccrualBalance>();
    public IQueryable<CurrentFacultyWithAccrual> CurrentFacultyWithAccrual => Set<CurrentFacultyWithAccrual>();
    public DbSet<Department> Departments => Set<Department>();
    public DbSet<DepartmentChairAssignment> DepartmentChairAssignments => Set<DepartmentChairAssignment>();
    public DbSet<DepartmentEmailRouting> DepartmentEmailRoutings => Set<DepartmentEmailRouting>();
    public DbSet<EmployeeReportingDepartmentOverride> EmployeeReportingDepartmentOverrides => Set<EmployeeReportingDepartmentOverride>();
    public IQueryable<EmployeeAccrualBalance> EmployeeAccrualBalances => Set<EmployeeAccrualBalance>().AsNoTracking();
    public IQueryable<Person> People => Set<Person>().AsNoTracking();
    public DbSet<LeaveRequest> LeaveRequests => Set<LeaveRequest>();
    public DbSet<LeaveRequestAction> LeaveRequestActions => Set<LeaveRequestAction>();
    public DbSet<LeaveRequestDay> LeaveRequestDays => Set<LeaveRequestDay>();
    public DbSet<LeaveType> LeaveTypes => Set<LeaveType>();
    public DbSet<OutboundMessage> OutboundMessages => Set<OutboundMessage>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        AppUser.Configure(modelBuilder.Entity<AppUser>());
        AppAdminAssignment.Configure(modelBuilder.Entity<AppAdminAssignment>());
        Cluster.Configure(modelBuilder.Entity<Cluster>());
        modelBuilder.Entity<Cluster>().HasQueryFilter(cluster => cluster.IsActive);
        ClusterCaoAssignment.Configure(modelBuilder.Entity<ClusterCaoAssignment>());
        modelBuilder.Entity<ClusterCaoAssignment>().HasQueryFilter(assignment =>
            assignment.Cluster != null && assignment.Cluster.IsActive);
        CurrentFacultyAccrualBalance.Configure(modelBuilder.Entity<CurrentFacultyAccrualBalance>());
        Domain.CurrentFacultyWithAccrual.Configure(modelBuilder.Entity<CurrentFacultyWithAccrual>());
        Department.Configure(modelBuilder.Entity<Department>());
        modelBuilder.Entity<Department>().HasQueryFilter(department =>
            department.IsActive && (!department.ClusterId.HasValue ||
                (department.Cluster != null && department.Cluster.IsActive)));
        DepartmentChairAssignment.Configure(modelBuilder.Entity<DepartmentChairAssignment>());
        modelBuilder.Entity<DepartmentChairAssignment>().HasQueryFilter(assignment =>
            assignment.Department != null &&
            assignment.Department.IsActive &&
            (!assignment.Department.ClusterId.HasValue ||
             (assignment.Department.Cluster != null && assignment.Department.Cluster.IsActive)));
        DepartmentEmailRouting.Configure(modelBuilder.Entity<DepartmentEmailRouting>());
        modelBuilder.Entity<DepartmentEmailRouting>().HasQueryFilter(routing =>
            routing.Department != null &&
            routing.Department.IsActive &&
            (!routing.Department.ClusterId.HasValue ||
             (routing.Department.Cluster != null && routing.Department.Cluster.IsActive)));
        EmployeeReportingDepartmentOverride.Configure(modelBuilder.Entity<EmployeeReportingDepartmentOverride>());
        modelBuilder.Entity<EmployeeReportingDepartmentOverride>().HasQueryFilter(overrideRecord =>
            overrideRecord.Department != null &&
            overrideRecord.Department.IsActive &&
            (!overrideRecord.Department.ClusterId.HasValue ||
             (overrideRecord.Department.Cluster != null && overrideRecord.Department.Cluster.IsActive)));
        EmployeeAccrualBalance.Configure(modelBuilder.Entity<EmployeeAccrualBalance>());
        Person.Configure(modelBuilder.Entity<Person>());
        LeaveRequest.Configure(modelBuilder.Entity<LeaveRequest>());
        LeaveRequestAction.Configure(modelBuilder.Entity<LeaveRequestAction>());
        LeaveRequestDay.Configure(modelBuilder.Entity<LeaveRequestDay>());
        LeaveType.Configure(modelBuilder.Entity<LeaveType>());
        OutboundMessage.Configure(modelBuilder.Entity<OutboundMessage>());
    }
}
