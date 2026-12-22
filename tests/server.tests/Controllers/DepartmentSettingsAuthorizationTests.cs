using System.Security.Claims;
using FluentAssertions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc.ActionConstraints;
using Microsoft.AspNetCore.Mvc.Controllers;
using Microsoft.AspNetCore.Mvc.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Server.Controllers;

namespace Server.Tests.Controllers;

public class DepartmentSettingsAuthorizationTests
{
    [Theory]
    [InlineData("Admin")]
    [InlineData("CAO")]
    [InlineData("Faculty")]
    [InlineData("Chair")]
    [InlineData(null)]
    public async Task Effective_endpoint_policies_keep_admin_controllers_admin_only(string? role)
    {
        using var services = CreateServices();
        var authorization = services.GetRequiredService<IAuthorizationService>();
        var policies = services.GetRequiredService<IAuthorizationPolicyProvider>();
        var principal = new ClaimsPrincipal(role == null
            ? new ClaimsIdentity()
            : new ClaimsIdentity([new Claim(ClaimTypes.Role, role)], "Test"));
        var actions = GetActions(services);
        actions.Should().HaveCount(26);

        foreach (var action in actions)
        {
            var metadata = action.EndpointMetadata;
            metadata.OfType<IAllowAnonymous>().Should().BeEmpty();
            var policy = await AuthorizationPolicy.CombineAsync(policies, metadata.OfType<IAuthorizeData>());
            policy.Should().NotBeNull();
            var result = await authorization.AuthorizeAsync(principal, null, policy!);
            var expected = role == "Admin" ||
                (role == "CAO" && (action.ControllerTypeInfo.AsType() == typeof(DepartmentSettingsController) ||
                    (action.ControllerTypeInfo.AsType() == typeof(RolesController) &&
                     new[] { "GetRolesAsync", "SearchCandidatesAsync", "AddChairAsync", "RemoveChairAsync" }.Contains(action.MethodInfo.Name))));
            result.Succeeded.Should().Be(expected, $"{role ?? "anonymous"} access to {action.DisplayName}");
        }
    }

    [Fact]
    public void Shared_actions_keep_the_existing_routes_without_duplicate_endpoints()
    {
        using var services = CreateServices();
        var actions = GetActions(services);
        var sharedActions = actions.Where(action => action.ControllerTypeInfo.AsType() == typeof(DepartmentSettingsController));
        sharedActions.SelectMany(GetEndpoints).Should().BeEquivalentTo(
            "GET api/admin/faculty",
            "GET api/admin/departments",
            "PATCH api/admin/departments/{departmentCode}",
            "POST api/admin/departments/{departmentCode}/routing-emails",
            "DELETE api/admin/departments/{departmentCode}/routing-emails/{id:int}",
            "GET api/admin/departments/{departmentCode}/pending-request-count");
        actions.SelectMany(GetEndpoints).Should().OnlyHaveUniqueItems();
    }

    private static IEnumerable<string> GetEndpoints(ControllerActionDescriptor action) =>
        action.ActionConstraints!.OfType<HttpMethodActionConstraint>()
            .SelectMany(constraint => constraint.HttpMethods)
            .Select(method => $"{method} {action.AttributeRouteInfo!.Template}");

    private static ControllerActionDescriptor[] GetActions(IServiceProvider services) =>
        services.GetRequiredService<IActionDescriptorCollectionProvider>().ActionDescriptors.Items
            .OfType<ControllerActionDescriptor>()
            .Where(action => action.ControllerTypeInfo.AsType() == typeof(AdminController) ||
                action.ControllerTypeInfo.AsType() == typeof(AdminDepartmentsController) ||
                action.ControllerTypeInfo.AsType() == typeof(DepartmentSettingsController) ||
                action.ControllerTypeInfo.AsType() == typeof(RolesController))
            .ToArray();

    private static ServiceProvider CreateServices()
    {
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddControllers().AddApplicationPart(typeof(AdminController).Assembly);
        services.AddAuthorization(options =>
        {
            options.AddPolicy("AdminOnly", policy => policy.RequireRole("Admin"));
            options.AddPolicy("DepartmentSettings", policy => policy.RequireRole("Admin", "CAO"));
        });
        return services.BuildServiceProvider();
    }
}
