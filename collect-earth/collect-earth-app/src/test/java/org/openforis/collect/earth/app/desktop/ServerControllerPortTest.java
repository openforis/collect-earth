package org.openforis.collect.earth.app.desktop;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.net.BindException;
import java.util.Properties;

import org.junit.jupiter.api.Test;
import org.openforis.collect.earth.app.service.LocalPropertiesService;
import org.openforis.collect.earth.app.service.LocalPropertiesService.EarthProperty;

class ServerControllerPortTest {

	// What Jetty throws when the port is taken (JAVA-COLLECT-EARTH-557)
	@Test
	void aBindFailureWrappedByJettyIsAPortInUse() {
		IOException jetty = new IOException("Failed to bind to /127.0.0.1:8028", new BindException("Address already in use: bind"));

		assertTrue(ServerController.isPortInUse(jetty));
	}

	@Test
	void otherInputOutputFailuresAreNot() {
		assertFalse(ServerController.isPortInUse(new IOException("The template could not be read")));
	}

	// The second start of a client probed and handed over to the remote server's port, not the one it listens on
	@Test
	void aClientListensOnItsLocalPort() {
		LocalPropertiesService properties = new LocalPropertiesService(new Properties());
		properties.setValue(EarthProperty.OPERATION_MODE, "client_mode");
		properties.setValue(EarthProperty.HOST_KEY, "office-server");
		properties.setValue(EarthProperty.HOST_PORT_KEY, "9000");
		properties.setValue(EarthProperty.LOCAL_PORT_KEY, "8028");

		assertEquals("8028", ServerController.listeningPort(properties));
	}
}
