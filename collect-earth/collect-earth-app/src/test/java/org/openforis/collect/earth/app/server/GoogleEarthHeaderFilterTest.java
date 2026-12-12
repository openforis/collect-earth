package org.openforis.collect.earth.app.server;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

/** Any origin may read the answers of the Planet page's endpoints only, not the plots' or their data */
public class GoogleEarthHeaderFilterTest {

	private static MockHttpServletResponse answer(String path) throws Exception {
		MockHttpServletRequest request = new MockHttpServletRequest("POST", "/earth" + path);
		request.setContextPath("/earth");
		request.setServletPath(path);
		request.addHeader("Origin", "https://evil.example");
		MockHttpServletResponse response = new MockHttpServletResponse();
		new GoogleEarthHeaderFilter().doFilter(request, response, new MockFilterChain());
		return response;
	}

	@Test
	public void onlyThePlanetPageIsAnsweredToAnyOrigin() throws Exception {
		assertEquals("*", answer("/planetTileUrl").getHeader("Access-Control-Allow-Origin"));
		assertEquals("*", answer("/planetAvailableImagery").getHeader("Access-Control-Allow-Origin"));
		for (String path : new String[] { "/plotsIndex", "/plotDetail", "/placemark-info-expanded", "/save-data-expanded", "/api/settings" }) {
			assertNull(answer(path).getHeader("Access-Control-Allow-Origin"), path);
		}
	}
}
