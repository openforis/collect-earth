package org.openforis.collect.earth.app.service.cloud;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.openforis.collect.earth.app.service.cloud.CloudApiClient.CloudApiException;
import org.openforis.collect.earth.app.service.cloud.CloudApiClient.JoinPreview;
import org.openforis.collect.earth.app.service.cloud.CloudApiClient.ProjectOffer;

import com.sun.net.httpserver.HttpServer;

/**
 * The projects a coordinator added the person to (ProjectOffersService), against a stand-in of collect-earth-cloud's
 * GET /v1/me/offers and POST /v1/me/offers/:id/accept|decline, with the answers its src/wire/account.ts types give.
 */
class CloudApiClientOffersTest {

	private HttpServer server;
	private CloudApiClient client;
	private String baseUrl;
	/** What each path answers (status, body) and the Authorization header each request carried */
	private final Map<String, Object[]> answers = new ConcurrentHashMap<>();
	private final Map<String, String> authorizations = new ConcurrentHashMap<>();

	@BeforeEach
	void start() throws IOException {
		server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
		server.createContext("/v1/me/offers", exchange -> {
			String key = exchange.getRequestMethod() + " " + exchange.getRequestURI().getPath();
			authorizations.put(key, String.valueOf(exchange.getRequestHeaders().getFirst("Authorization")));
			Object[] answer = answers.getOrDefault(key, new Object[] { 404, "{\"error\":\"not_found\"}" });
			byte[] body = ((String) answer[1]).getBytes(StandardCharsets.UTF_8);
			exchange.getResponseHeaders().set("Content-Type", "application/json");
			exchange.sendResponseHeaders((Integer) answer[0], body.length == 0 ? -1 : body.length);
			try (OutputStream out = exchange.getResponseBody()) {
				out.write(body);
			}
		});
		server.start();
		baseUrl = "http://127.0.0.1:" + server.getAddress().getPort();
		client = new CloudApiClient();
	}

	@AfterEach
	void stop() throws IOException {
		client.close();
		server.stop(0);
	}

	@Test
	void theOffersAreReadWithTheSessionToken() throws IOException {
		answers.put("GET /v1/me/offers", new Object[] { 200, "{\"offers\":[{\"id\":\"o1\",\"projectId\":\"p1\",\"projectName\":\"Forest 2026\",\"role\":\"operator\",\"offeredBy\":\"maria\",\"createdAt\":1},"
				+ "{\"id\":\"o2\",\"projectId\":\"p2\",\"projectName\":\"Wetlands\",\"role\":\"admin\",\"offeredBy\":null,\"createdAt\":2}]}" });
		List<ProjectOffer> offers = client.listOffers(baseUrl, "session-1");
		assertEquals(2, offers.size());
		assertEquals("o1", offers.get(0).getId());
		assertEquals("p1", offers.get(0).getProjectId());
		assertEquals("Forest 2026", offers.get(0).getProjectName());
		assertEquals("operator", offers.get(0).getRole());
		assertEquals("maria", offers.get(0).getOfferedBy());
		assertNull(offers.get(1).getOfferedBy());
		assertEquals("Bearer session-1", authorizations.get("GET /v1/me/offers"));
	}

	@Test
	void aServerOlderThanTheOffersHasNone() throws IOException {
		// Its 404 for an unknown route
		assertTrue(client.listOffers(baseUrl, "session-1").isEmpty());
	}

	@Test
	void aSessionEndedIsAnError() {
		answers.put("GET /v1/me/offers", new Object[] { 401, "{\"error\":\"unauthorized\"}" });
		CloudApiException e = assertThrows(CloudApiException.class, () -> client.listOffers(baseUrl, "old"));
		assertEquals(401, e.getStatus());
	}

	@Test
	void acceptingGivesTheProjectJoinedAndDecliningNothing() throws IOException {
		answers.put("POST /v1/me/offers/o1/accept", new Object[] { 200, "{\"projectId\":\"p1\",\"projectName\":\"Forest 2026\",\"role\":\"reviewer\"}" });
		answers.put("POST /v1/me/offers/o2/decline", new Object[] { 204, "" });
		JoinPreview joined = client.acceptOffer(baseUrl, "session-1", "o1");
		assertEquals("p1", joined.getProjectId());
		assertEquals("reviewer", joined.getRole());
		client.declineOffer(baseUrl, "session-1", "o2");
		assertEquals("Bearer session-1", authorizations.get("POST /v1/me/offers/o2/decline"));
		// An offer answered already, or not theirs
		assertThrows(CloudApiException.class, () -> client.acceptOffer(baseUrl, "session-1", "o3"));
	}
}
