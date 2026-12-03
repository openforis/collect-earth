package org.openforis.collect.earth.app.desktop;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.Properties;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.openforis.collect.earth.app.EarthConstants.CollectDBDriver;
import org.openforis.collect.earth.app.service.LocalPropertiesService;
import org.openforis.collect.earth.app.service.LocalPropertiesService.EarthProperty;

/** PostgreSQL unreachable at start: the run goes on SQLite, and the services must act as on SQLite */
class ServerControllerFallbackTest {

	private final LocalPropertiesService before = ServerController.localPropertiesService;

	@AfterEach
	void restore() {
		ServerController.localPropertiesService = before;
		LocalPropertiesService.setPostgreSqlFallback(false);
	}

	@Test
	void theFallbackRunIsSqliteWithItsOwnIpccDatabase() {
		LocalPropertiesService properties = new LocalPropertiesService(new Properties());
		properties.setValue(EarthProperty.DB_DRIVER, CollectDBDriver.POSTGRESQL.name());
		properties.setValue(EarthProperty.DB_HOST, "db.example");
		properties.setValue(EarthProperty.DB_PORT, "5432");
		properties.setValue(EarthProperty.DB_NAME, "collect");
		ServerController.localPropertiesService = properties;

		// The IPCC database of SQLite is its own file, never the collection database
		String sqliteUrl = ServerController.getIpccDbURL(CollectDBDriver.SQLITE);
		assertTrue(sqliteUrl.endsWith(ServerController.IPCC_RDB_SUFFIX), sqliteUrl);
		assertEquals("jdbc:postgresql://db.example:5432/collect", ServerController.getIpccDbURL(CollectDBDriver.POSTGRESQL));

		LocalPropertiesService.setPostgreSqlFallback(true);
		assertTrue(properties.isUsingSqliteDB());
		assertFalse(properties.isUsingPostgreSqlDB());
		// The saved choice is kept for the next start
		assertEquals(CollectDBDriver.POSTGRESQL, properties.getCollectDBDriver());
	}
}
