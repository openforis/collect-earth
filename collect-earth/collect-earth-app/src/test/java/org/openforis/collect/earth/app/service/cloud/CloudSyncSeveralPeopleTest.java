package org.openforis.collect.earth.app.service.cloud;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.io.File;
import java.lang.reflect.Field;
import java.util.Arrays;
import java.util.Collections;
import java.util.Date;
import java.util.Map;

import org.apache.commons.dbcp2.BasicDataSource;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.openforis.collect.earth.app.service.EarthSurveyService;
import org.openforis.collect.earth.app.service.LocalPropertiesService;
import org.openforis.collect.earth.app.service.LocalPropertiesService.CloudBinding;
import org.openforis.collect.earth.app.service.cloud.CloudApiClient.BatchResult;
import org.openforis.collect.model.CollectRecord;
import org.openforis.collect.model.CollectSurvey;

/**
 * Several people collecting on one computer, each with their own account (docs/plans/2026-12-14-several-people-one-computer.md):
 * the records one of them saved are never sent with another's sign-in, as the server stores what a sign-in sends under its
 * username. They wait for their own account, and are counted apart.
 */
public class CloudSyncSeveralPeopleTest {

	private static final String SERVER = "https://cloud.example.org";

	@TempDir
	File folder;

	private BasicDataSource dataSource;
	private final LocalPropertiesService properties = mock(LocalPropertiesService.class);
	private final EarthSurveyService surveys = mock(EarthSurveyService.class);
	private final CloudApiClient api = mock(CloudApiClient.class);
	private final CloudRecordSerializer serializer = mock(CloudRecordSerializer.class);
	private final CloudSyncQueueDao queue = new CloudSyncQueueDao();
	private final CloudSyncService sync = new CloudSyncService();

	private static void inject(Object target, String name, Object value) throws Exception {
		Field field = target.getClass().getDeclaredField(name);
		field.setAccessible(true);
		field.set(target, value);
	}

	@BeforeEach
	public void wire() throws Exception {
		dataSource = new BasicDataSource();
		dataSource.setDriverClassName("org.sqlite.JDBC");
		dataSource.setUrl("jdbc:sqlite:" + new File(folder, "collect.db").getAbsolutePath());
		dataSource.setMaxTotal(1);
		inject(queue, "dataSource", dataSource);
		inject(queue, "properties", properties);
		inject(sync, "earthSurveyService", surveys);
		inject(sync, "localPropertiesService", properties);
		inject(sync, "queueDao", queue);
		inject(sync, "serializer", serializer);
		inject(sync, "apiClient", api);
		inject(sync, "started", new java.util.concurrent.atomic.AtomicBoolean(true));
		CollectSurvey survey = mock(CollectSurvey.class);
		when(survey.getUri()).thenReturn("uri:kenya");
		when(surveys.getCollectSurvey()).thenReturn(survey);
		when(properties.getCloudProjectId()).thenReturn("p-kenya");
		when(properties.getCloudSyncUrl()).thenReturn(SERVER);
		when(properties.getCloudSyncToken()).thenReturn("token");
		when(properties.getKnownCloudAccounts(SERVER)).thenReturn(Arrays.asList("ana", "bob"));
		when(properties.getCloudBindings()).thenReturn(Collections.singletonList(new CloudBinding("/projects/kenya", SERVER, "p-kenya", "Kenya", "bob")));
	}

	@AfterEach
	public void close() throws Exception {
		dataSource.close();
	}

	private void signedIn(String account) {
		when(properties.getCloudAccount(SERVER)).thenReturn(account);
	}

	private void sends(String key, String operator, Date saved) throws Exception {
		CollectRecord record = mock(CollectRecord.class);
		when(surveys.loadRecord(new String[] { key })).thenReturn(record);
		when(serializer.serialize(record, key, "uri:kenya")).thenReturn(CloudRecordSerializer.tombstone(key, "uri:kenya", operator, saved));
	}

	@Test
	public void anasRecordsWaitForHerWhileBobIsSignedIn() throws Exception {
		Date saved = new Date();
		queue.enqueue("1", "uri:kenya", "p-kenya", "ana", saved, false);
		queue.enqueue("2", "uri:kenya", "p-kenya", "bob", saved, false);
		sends("1", "ana", saved);
		sends("2", "bob", saved);
		signedIn("bob");
		when(api.uploadRecordsBatch(anyList())).thenReturn(Collections.singletonList(new BatchResult("2", "stored", null)));

		sync.syncCycle();

		verify(surveys, never()).loadRecord(new String[] { "1" });
		assertEquals("SYNCED", queue.getRecordStatus("2", "uri:kenya", "p-kenya"));
		assertEquals("PENDING", queue.getRecordStatus("1", "uri:kenya", "p-kenya"));
		// Bob's status is his: nothing of his left to send; Ana's plot waits for her, said apart
		assertEquals(0, sync.getStatusSnapshot().getPending());
		assertEquals(Map.of("ana", 1), sync.waitingForOthers());
		assertTrue(sync.waitsForOther("1"));
		assertFalse(sync.waitsForOther("2"));
		// What signing out of the server would leave, by account
		assertEquals(Map.of("ana", 1), sync.unsentByAccount(SERVER));

		// Ana signs in again: hers go now, with her sign-in
		signedIn("ana");
		when(api.uploadRecordsBatch(anyList())).thenReturn(Collections.singletonList(new BatchResult("1", "stored", null)));
		sync.syncCycle();
		assertEquals("SYNCED", queue.getRecordStatus("1", "uri:kenya", "p-kenya"));
		assertTrue(sync.waitingForOthers().isEmpty());
	}

	@Test
	public void aNameThatIsNoAccountIsTheSignedInPersonsAsBefore() throws Exception {
		Date saved = new Date();
		// Typed before the accounts (a name, not a username): nobody else's, sent with the sign-in as before
		queue.enqueue("3", "uri:kenya", "p-kenya", "Juan Perez", saved, false);
		sends("3", "Juan Perez", saved);
		signedIn("bob");
		when(api.uploadRecordsBatch(anyList())).thenReturn(Collections.singletonList(new BatchResult("3", "stored", null)));
		sync.syncCycle();
		assertEquals("SYNCED", queue.getRecordStatus("3", "uri:kenya", "p-kenya"));
		assertFalse(sync.waitsForOther("3"));
	}

	@Test
	public void signedOutNobodysRecordsAreHeldBackAndNothingIsSent() throws Exception {
		queue.enqueue("1", "uri:kenya", "p-kenya", "ana", new Date(), false);
		signedIn(null);
		when(properties.getCloudSyncToken()).thenReturn("");
		sync.syncCycle();
		verify(api, never()).uploadRecordsBatch(anyList());
		assertEquals("PENDING", queue.getRecordStatus("1", "uri:kenya", "p-kenya"));
		assertTrue(sync.waitingForOthers().isEmpty());
	}
}
