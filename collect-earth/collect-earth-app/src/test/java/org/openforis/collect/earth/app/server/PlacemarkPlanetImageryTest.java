package org.openforis.collect.earth.app.server;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

/** Only the Planet Daily page this run generated may search with the user's Planet key */
class PlacemarkPlanetImageryTest {

	private static MockHttpServletResponse answer(String token) throws Exception {
		MockHttpServletRequest request = new MockHttpServletRequest("POST", "/earth/planetTileUrl");
		if (token != null) {
			request.addParameter("token", token);
		}
		MockHttpServletResponse response = new MockHttpServletResponse();
		boolean refused = PlacemarkPlanetImagery.refused(request, response);
		assertEquals(refused, response.getStatus() == 403);
		return response;
	}

	@Test
	void anotherPageIsRefused() throws Exception {
		assertEquals(403, answer(null).getStatus());
		assertEquals(403, answer("").getStatus());
		assertEquals(403, answer("guess").getStatus());
	}

	@Test
	void theGeneratedPagePasses() throws Exception {
		MockHttpServletResponse response = new MockHttpServletResponse();
		MockHttpServletRequest request = new MockHttpServletRequest("POST", "/earth/planetTileUrl");
		request.addParameter("token", PlacemarkPlanetImagery.REQUEST_TOKEN);
		assertFalse(PlacemarkPlanetImagery.refused(request, response));
		assertTrue(response.getStatus() == 200);
	}
}
