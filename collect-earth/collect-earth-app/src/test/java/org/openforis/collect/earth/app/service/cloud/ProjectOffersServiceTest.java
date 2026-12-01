package org.openforis.collect.earth.app.service.cloud;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.io.IOException;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.openforis.collect.earth.app.service.LocalPropertiesService;
import org.openforis.collect.earth.app.service.cloud.CloudApiClient.CloudApiException;
import org.openforis.collect.earth.app.service.cloud.CloudApiClient.JoinPreview;
import org.openforis.collect.earth.app.service.cloud.CloudApiClient.ProjectOffer;
import org.openforis.collect.earth.app.service.cloud.CloudService.InvalidCloudRequestException;
import org.openforis.collect.earth.app.service.notices.NoticeService;

/** The projects a coordinator added the person to, asked at a start (ProjectOffersService). */
class ProjectOffersServiceTest {

	private static final String SERVER = "https://cloud.example.org";

	private final CloudApiClient api = mock(CloudApiClient.class);
	private final LocalPropertiesService properties = mock(LocalPropertiesService.class);
	private final CloudService cloud = mock(CloudService.class);
	private final NoticeService notices = new NoticeService();
	private final AtomicInteger restarts = new AtomicInteger();
	private ProjectOffersService offers;

	@BeforeEach
	void setUp() {
		offers = new ProjectOffersService(api, properties, cloud, notices, restarts::incrementAndGet);
		Map<String, String> accounts = new LinkedHashMap<>();
		accounts.put(SERVER, "ana");
		when(properties.getCloudAccounts()).thenReturn(accounts);
		when(properties.getCloudToken(SERVER)).thenReturn("token");
	}

	private static ProjectOffer offer(String id, String project, String role, String by) {
		return new ProjectOffer(id, "p-" + id, project, role, by);
	}

	private List<Map<String, Object>> pending() {
		return notices.pending();
	}

	@SuppressWarnings("unchecked")
	private static List<String> optionIds(Map<String, Object> notice) {
		List<String> ids = new java.util.ArrayList<>();
		for (Map<String, String> option : (List<Map<String, String>>) notice.get("options")) {
			ids.add(option.get("id"));
		}
		return ids;
	}

	@Test
	void eachProjectWaitingIsAskedWithWhoAddedThemAndTheRole() throws IOException {
		when(api.listOffers(SERVER, "token")).thenReturn(Arrays.asList(offer("o1", "Forest 2026", "operator", "maria"), offer("o2", "Wetlands", "admin", null)));
		offers.check();
		List<Map<String, Object>> shown = pending();
		assertEquals(2, shown.size());
		String first = (String) shown.get(0).get("message");
		assertTrue(first.contains("maria added you to the project \"Forest 2026\" on cloud.example.org, as collector"), first);
		assertTrue(((String) shown.get(1).get("message")).startsWith("You were added to the project \"Wetlands\""), (String) shown.get(1).get("message"));
		assertTrue(((String) shown.get(1).get("message")).contains("as coordinator"));
		assertEquals(Arrays.asList(ProjectOffersService.ACCEPT, ProjectOffersService.DECLINE, ProjectOffersService.LATER), optionIds(shown.get(0)));
		// Asked once while they wait
		offers.check();
		assertEquals(2, pending().size());
	}

	@Test
	void acceptingJoinsDownloadsTheProjectAndStartsAgain() throws Exception {
		when(api.listOffers(SERVER, "token")).thenReturn(Collections.singletonList(offer("o1", "Forest 2026", "operator", "maria")));
		when(api.acceptOffer(SERVER, "token", "o1")).thenReturn(new JoinPreview("p-o1", "Forest 2026", "operator", true));
		offers.check();
		notices.answer((String) pending().get(0).get("id"), ProjectOffersService.ACCEPT);
		verify(api).acceptOffer(SERVER, "token", "o1");
		verify(cloud).open("p-o1", SERVER, false);
		assertEquals(1, restarts.get());
	}

	@Test
	void decliningForgetsItAndLaterAsksAgainAtTheNextStart() throws Exception {
		when(api.listOffers(SERVER, "token")).thenReturn(Collections.singletonList(offer("o1", "Forest 2026", "reviewer", "maria")));
		offers.check();
		notices.answer((String) pending().get(0).get("id"), ProjectOffersService.LATER);
		verify(api, never()).declineOffer(anyString(), anyString(), anyString());
		verify(api, never()).acceptOffer(anyString(), anyString(), anyString());
		offers.check();
		notices.answer((String) pending().get(0).get("id"), ProjectOffersService.DECLINE);
		verify(api).declineOffer(SERVER, "token", "o1");
		verify(cloud, never()).open(anyString(), anyString(), anyBoolean());
		assertEquals(0, restarts.get());
	}

	@Test
	void otherPeoplesPlotsHereAreSaidAndTheProjectOpenedOnlyWhenConfirmed() throws Exception {
		when(api.listOffers(SERVER, "token")).thenReturn(Collections.singletonList(offer("o1", "Forest 2026", "operator", null)));
		doThrow(new InvalidCloudRequestException("cloud.othersRecords", "Plots of other people are here.")).when(cloud).open("p-o1", SERVER, false);
		offers.check();
		notices.answer((String) pending().get(0).get("id"), ProjectOffersService.ACCEPT);
		Map<String, Object> asked = pending().get(0);
		assertEquals("Plots of other people are here.", asked.get("message"));
		assertEquals(0, restarts.get());
		notices.answer((String) asked.get("id"), ProjectOffersService.OPEN_ANYWAY);
		verify(cloud).open("p-o1", SERVER, true);
		assertEquals(1, restarts.get());
	}

	@Test
	void aProjectAcceptedButNotOpenedSaysWhereToOpenItLater() throws Exception {
		when(api.listOffers(SERVER, "token")).thenReturn(Collections.singletonList(offer("o1", "Forest 2026", "operator", null)));
		doThrow(new IOException("offline")).when(cloud).open(anyString(), anyString(), anyBoolean());
		offers.check();
		notices.answer((String) pending().get(0).get("id"), ProjectOffersService.ACCEPT);
		String message = (String) pending().get(0).get("message");
		assertTrue(message.contains("You joined \"Forest 2026\"") && message.contains("Switch project"), message);
		assertEquals(0, restarts.get());
	}

	@Test
	void aServerOutOfReachOrASessionEndedAsksNothing() throws Exception {
		Map<String, String> accounts = new LinkedHashMap<>();
		accounts.put(SERVER, "ana");
		accounts.put("https://other.org", "ana");
		when(properties.getCloudAccounts()).thenReturn(accounts);
		when(properties.getCloudToken("https://other.org")).thenReturn("token2");
		when(api.listOffers(SERVER, "token")).thenThrow(new CloudApiException("listOffers failed with HTTP 401", 401, "unauthorized"));
		when(api.listOffers("https://other.org", "token2")).thenReturn(Collections.singletonList(offer("o9", "Mangroves", "operator", "luis")));
		offers.check();
		assertEquals(1, pending().size());
		assertTrue(((String) pending().get(0).get("message")).contains("Mangroves"));
		verify(cloud, never()).open(any(), any(), anyBoolean());
	}
}
