package org.openforis.collect.earth.app.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.openforis.collect.model.CollectSurvey;
import org.openforis.collect.model.CollectSurveyContext;
import org.openforis.idm.metamodel.EntityDefinition;
import org.openforis.idm.metamodel.Schema;
import org.openforis.idm.metamodel.TextAttributeDefinition;

public class KmlImportServiceTest {

	@TempDir
	File folder;

	private static CollectSurvey survey() {
		CollectSurvey survey = new CollectSurveyContext().createSurvey();
		survey.setName("kml_points");
		Schema schema = survey.getSchema();
		EntityDefinition plot = schema.createEntityDefinition();
		plot.setName("plot");
		schema.addRootEntityDefinition(plot);
		TextAttributeDefinition id = schema.createTextAttributeDefinition();
		id.setName("id");
		id.setKey(true);
		plot.addChildDefinition(id);
		return survey;
	}

	/** A KML whose elements carry a prefix (k:Placemark) gives its points; a polygon gives no plot without coordinates */
	@Test
	public void thePointsOfAKmlWithPrefixedElementsAreRead() throws Exception {
		File kml = new File(folder, "points.kml");
		Files.write(kml.toPath(), ("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n"
				+ "<k:kml xmlns:k=\"http://www.opengis.net/kml/2.2\"><k:Document>"
				+ "<k:Placemark><k:name>a</k:name><k:Point><k:coordinates>2.1,41.5,0</k:coordinates></k:Point></k:Placemark>"
				+ "<k:Placemark><k:Polygon><k:outerBoundaryIs><k:LinearRing><k:coordinates>2,41 2.1,41 2,41.1 2,41</k:coordinates>"
				+ "</k:LinearRing></k:outerBoundaryIs></k:Polygon></k:Placemark>"
				+ "<k:Placemark><k:MultiGeometry><k:Point><k:coordinates>2.2,41.6</k:coordinates></k:Point></k:MultiGeometry></k:Placemark>"
				+ "</k:Document></k:kml>").getBytes(StandardCharsets.UTF_8));
		KmlImportService service = new KmlImportService();
		service.earthSurveyService = mock(EarthSurveyService.class);
		when(service.earthSurveyService.getCollectSurvey()).thenReturn(survey());

		File csv = service.extractPointsToCsv(kml);

		List<String> lines = Files.readAllLines(csv.toPath(), StandardCharsets.UTF_8);
		assertEquals(3, lines.size(), lines.toString());
		assertTrue(lines.get(1).contains("41.5,2.1"), lines.get(1));
		assertTrue(lines.get(2).contains("41.6,2.2"), lines.get(2));
	}
}
