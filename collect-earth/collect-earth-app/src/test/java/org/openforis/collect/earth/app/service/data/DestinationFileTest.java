package org.openforis.collect.earth.app.service.data;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.io.File;

import org.junit.jupiter.api.Test;

/** An export is written with its own extension, whatever path a page names */
public class DestinationFileTest {

	@Test
	public void keepsAPathWithTheExtensionAndAddsItToAnyOther() {
		assertEquals(new File("out/plots.csv"), DestinationFile.of(" out/plots.csv ", "csv"));
		assertEquals(new File("out/plots.CSV"), DestinationFile.of("out/plots.CSV", "csv"));
		assertEquals(new File("out/plots.csv"), DestinationFile.of("out/plots", "csv"));
		assertEquals(new File("Startup/x.bat.csv"), DestinationFile.of("Startup/x.bat", "csv"));
		assertEquals(new File("a.kml.zip"), DestinationFile.of("a.kml", "zip"));
	}
}
