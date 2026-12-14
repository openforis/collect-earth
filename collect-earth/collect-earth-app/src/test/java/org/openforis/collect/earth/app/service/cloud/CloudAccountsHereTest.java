package org.openforis.collect.earth.app.service.cloud;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.util.Arrays;
import java.util.Collections;
import java.util.Properties;

import org.junit.jupiter.api.Test;
import org.openforis.collect.earth.app.service.LocalPropertiesService;

/**
 * The accounts that signed in to a server on this computer are remembered, the one signed in now among them: the sync
 * keeps each one's records for their own sign-in (docs/plans/2026-12-14-several-people-one-computer.md).
 */
public class CloudAccountsHereTest {

	private static final String SERVER = "https://cloud.example.org/";

	@Test
	public void theAccountsThatSignedInHereAreRememberedAfterTheySignOut() {
		LocalPropertiesService properties = new LocalPropertiesService(new Properties());
		assertNull(properties.getCloudAccount(SERVER));
		assertEquals(Collections.emptyList(), properties.getKnownCloudAccounts(SERVER));

		properties.saveCloudToken(SERVER, "ana", "token-a");
		assertEquals("ana", properties.getCloudAccount(SERVER));
		assertEquals("ana", properties.getCloudAccount("https://cloud.example.org"));

		properties.saveCloudToken(SERVER, null, "");
		assertNull(properties.getCloudAccount(SERVER), "signed out: nobody");
		assertEquals(Collections.singletonList("ana"), properties.getKnownCloudAccounts(SERVER));

		properties.saveCloudToken(SERVER, "bob", "token-b");
		assertEquals("bob", properties.getCloudAccount(SERVER));
		assertEquals(Arrays.asList("ana", "bob"), properties.getKnownCloudAccounts(SERVER));
		// Signing in again as someone known adds nobody
		properties.saveCloudToken(SERVER, "ana", "token-a2");
		assertEquals(Arrays.asList("ana", "bob"), properties.getKnownCloudAccounts(SERVER));
		assertEquals(Collections.emptyList(), properties.getKnownCloudAccounts("https://other.example.org"));
	}
}
