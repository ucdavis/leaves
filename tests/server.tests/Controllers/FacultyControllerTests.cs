using System.Security.Claims;
using FluentAssertions;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Server.Controllers;

namespace Server.Tests.Controllers;

public class FacultyControllerTests
{
    [Fact]
    public async Task Chair_only_cannot_access_personal_leave_endpoints()
    {
        // A forbidden request must never reach the personal leave service.
        var controller = new FacultyController(null!)
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    User = new ClaimsPrincipal(new ClaimsIdentity([
                        new Claim(ClaimTypes.Role, "Chair"),
                    ], "test")),
                },
            },
        };

        (await controller.GetDashboard(default)).Should().BeOfType<ForbidResult>();
        (await controller.GetHistory(default)).Should().BeOfType<ForbidResult>();
        (await controller.GetRequest(1, default)).Should().BeOfType<ForbidResult>();
        (await controller.CreateRequest(null!, default)).Should().BeOfType<ForbidResult>();
    }
}
