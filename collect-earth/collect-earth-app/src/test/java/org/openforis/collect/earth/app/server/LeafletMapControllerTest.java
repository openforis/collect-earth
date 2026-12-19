package org.openforis.collect.earth.app.server;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.openforis.collect.earth.app.service.AbstractEarthSurveyService.PlotStatus;
import org.openforis.collect.earth.app.service.LocalPropertiesService;
import org.openforis.collect.earth.app.service.PlotFileIndex;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.util.ReflectionTestUtils;

/** What {@link LeafletMapController} tells the plots map. */
public class LeafletMapControllerTest {

	@Test
	public void theStatusesAreNamedAsThePlotsMapNamesThem() {
		assertEquals("saved", LeafletMapController.statusName(PlotStatus.SUBMITTED));
		assertEquals("partial", LeafletMapController.statusName(PlotStatus.IN_PROGRESS));
		// a record with nothing answered, as opening a plot stored before, is not started
		assertEquals("empty", LeafletMapController.statusName(PlotStatus.NOT_STARTED));
	}

	@Test
	public void thePlotsVersionChangesWithThePlotFile(@TempDir Path folder) throws Exception {
		assertEquals("", LeafletMapController.plotsVersion(null));
		assertEquals("", LeafletMapController.plotsVersion(" "));
		assertEquals("", LeafletMapController.plotsVersion(folder.resolve("missing.csv").toString()));
		// No plot in it: a cloud participant holding none yet (an empty my-plots.csv), or only blank lines; a folder
		assertEquals("", LeafletMapController.plotsVersion(Files.writeString(folder.resolve("empty.csv"), "").toString()));
		assertEquals("", LeafletMapController.plotsVersion(Files.writeString(folder.resolve("blank.csv"), "\n \n").toString()));
		assertEquals("", LeafletMapController.plotsVersion(folder.toString()));
		assertEquals("", LeafletMapController.plotsVersion(Files.writeString(folder.resolve("bom.csv"), "\uFEFF\n").toString()));
		File all = Files.writeString(folder.resolve("all.csv"), "id,x,y\n").toFile();
		File assigned = Files.writeString(folder.resolve("assigned.csv"), "id,x,y\n").toFile();
		String version = LeafletMapController.plotsVersion(all.getPath());
		assertEquals(version, LeafletMapController.plotsVersion(all.getPath()));
		// another file, as the assigned one chosen in the settings
		assertNotEquals(version, LeafletMapController.plotsVersion(assigned.getPath()));
		// the same file, changed
		all.setLastModified(all.lastModified() + 5000);
		assertNotEquals(version, LeafletMapController.plotsVersion(all.getPath()));
		// replaced within the same second of the file system's clock: its size tells
		long at = all.lastModified();
		String before = LeafletMapController.plotsVersion(all.getPath());
		Files.writeString(all.toPath(), "id,x,y\n1,2,3\n");
		all.setLastModified(at);
		assertNotEquals(before, LeafletMapController.plotsVersion(all.getPath()));
	}

	private static org.openforis.collect.earth.app.service.PlotFileIndex.PlotIndex index(String[] ids, String[] labels, double[][] places) throws Exception {
		java.util.Map<String, Integer> position = new java.util.HashMap<>();
		java.util.List<String[]> rows = new java.util.ArrayList<>();
		for (int i = 0; i < ids.length; i++) {
			position.put(ids[i], i);
			rows.add(new String[] { ids[i] });
		}
		return new org.openforis.collect.earth.app.service.PlotFileIndex.PlotIndex("", "", "", null, new String[] { "id" }, java.util.Arrays.asList(ids),
				java.util.Arrays.asList(labels), java.util.Arrays.asList(places), rows, position, new com.fasterxml.jackson.databind.ObjectMapper());
	}

	@Test
	public void theIndexHasEveryPlotInAFewBytesAndFindsTheNeighbours() throws Exception {
		double m = 1 / 111_320.0;
		org.openforis.collect.earth.app.service.PlotFileIndex.PlotIndex index = index(new String[] { "a", "far", "b,2", "c" }, new String[] { null, null, "b", "" },
				new double[][] { { 0, 0 }, { 0, 5000 * m }, { 0, 300 * m }, { 0, 100 * m } });
		com.fasterxml.jackson.databind.JsonNode answer = new com.fasterxml.jackson.databind.ObjectMapper().readTree(index.json);
		assertEquals("[\"a\",\"far\",\"b,2\",\"c\"]", answer.get("ids").toString());
		assertEquals("[null,null,\"b\",\"\"]", answer.get("labels").toString());
		assertEquals(4, answer.get("latitudes").size());
		// itself first, the nearest next, none past the radius, at most the limit
		assertEquals(java.util.Arrays.asList(0, 3, 2), index.near(0, 1000, 10));
		assertEquals(java.util.Arrays.asList(0, 3), index.near(0, 1000, 2));
		assertEquals(java.util.Arrays.asList(1), index.near(1, 1000, 10));
	}

	@Test
	public void aRecordIsLoadedAgainOnlyWhenItChangedOrTheSurveyDid(@TempDir Path folder) throws Exception {
		String csv = Files.writeString(folder.resolve("plots.csv"), "id,x,y\n1,2,3\n").toString();
		LocalPropertiesService properties = mock(LocalPropertiesService.class);
		when(properties.getCsvFile()).thenReturn(csv);
		PlotFileIndex plotFileIndex = mock(PlotFileIndex.class);
		when(plotFileIndex.indexOf(csv)).thenReturn(index(new String[] { "1" }, new String[] { null }, new double[][] { { 3, 2 } }));
		org.openforis.collect.earth.app.service.EarthSurveyService surveys = mock(org.openforis.collect.earth.app.service.EarthSurveyService.class);
		when(surveys.getCollectSurvey()).thenReturn(mock(org.openforis.collect.model.CollectSurvey.class));
		org.openforis.collect.model.CollectRecordSummary summary = mock(org.openforis.collect.model.CollectRecordSummary.class);
		when(summary.getId()).thenReturn(7);
		when(summary.getRootEntityKeyValues()).thenReturn(java.util.List.of("1"));
		when(summary.getModifiedDate()).thenReturn(new java.util.Date(1000));
		when(surveys.getRecordSummariesSavedSince(org.mockito.ArgumentMatchers.any())).thenReturn(java.util.List.of(summary));
		LeafletMapController controller = new LeafletMapController();
		ReflectionTestUtils.setField(controller, "localPropertiesService", properties);
		ReflectionTestUtils.setField(controller, "plotFileIndex", plotFileIndex);
		ReflectionTestUtils.setField(controller, "earthSurveyService", surveys);

		MockHttpServletResponse first = new MockHttpServletResponse();
		controller.plotStatuses(first, null);
		controller.plotStatuses(new MockHttpServletResponse(), null);
		org.mockito.Mockito.verify(surveys, org.mockito.Mockito.times(1)).loadRecordOf(summary);
		assertEquals("{\"1\":\"empty\"}", new com.fasterxml.jackson.databind.ObjectMapper().readTree(first.getContentAsString()).get("statuses").toString());

		when(summary.getModifiedDate()).thenReturn(new java.util.Date(2000)); // saved again
		controller.plotStatuses(new MockHttpServletResponse(), null);
		org.mockito.Mockito.verify(surveys, org.mockito.Mockito.times(2)).loadRecordOf(summary);

		when(surveys.getCollectSurvey()).thenReturn(mock(org.openforis.collect.model.CollectSurvey.class)); // another survey
		controller.plotStatuses(new MockHttpServletResponse(), null);
		org.mockito.Mockito.verify(surveys, org.mockito.Mockito.times(3)).loadRecordOf(summary);
	}

	// The person's saves on another computer, brought from the cloud, keep the time they were saved there: before the
	// page's cursor, so a poll since it never had them, and the plot showed not done until Collect Earth started again
	@Test
	public void afterRecordsCameInOtherThanByTheFormThePollAnswersEveryPlotOnce(@TempDir Path folder) throws Exception {
		String csv = Files.writeString(folder.resolve("plots.csv"), "id,x,y\n1,2,3\n").toString();
		LocalPropertiesService properties = mock(LocalPropertiesService.class);
		when(properties.getCsvFile()).thenReturn(csv);
		PlotFileIndex plotFileIndex = mock(PlotFileIndex.class);
		when(plotFileIndex.indexOf(csv)).thenReturn(index(new String[] { "1" }, new String[] { null }, new double[][] { { 3, 2 } }));
		org.openforis.collect.earth.app.service.EarthSurveyService surveys = mock(org.openforis.collect.earth.app.service.EarthSurveyService.class);
		when(surveys.getCollectSurvey()).thenReturn(mock(org.openforis.collect.model.CollectSurvey.class));
		LeafletMapController controller = new LeafletMapController();
		ReflectionTestUtils.setField(controller, "localPropertiesService", properties);
		ReflectionTestUtils.setField(controller, "plotFileIndex", plotFileIndex);
		ReflectionTestUtils.setField(controller, "earthSurveyService", surveys);
		com.fasterxml.jackson.databind.ObjectMapper json = new com.fasterxml.jackson.databind.ObjectMapper();
		long cursor = System.currentTimeMillis();

		MockHttpServletResponse since = new MockHttpServletResponse();
		controller.plotStatuses(since, cursor);
		org.mockito.Mockito.verify(surveys).getRecordSummariesSavedSince(new java.util.Date(cursor));
		assertEquals(false, json.readTree(since.getContentAsString()).get("full").asBoolean());

		// Records brought (or an import, or plots deleted): the next poll is from the start, and says so
		when(surveys.getRecordsChangedAt()).thenReturn(cursor + 5);
		MockHttpServletResponse all = new MockHttpServletResponse();
		controller.plotStatuses(all, cursor);
		org.mockito.Mockito.verify(surveys).getRecordSummariesSavedSince(new java.util.Date(0));
		assertEquals(true, json.readTree(all.getContentAsString()).get("full").asBoolean());
		// and the poll after it, past that time, is since its cursor again
		MockHttpServletResponse after = new MockHttpServletResponse();
		controller.plotStatuses(after, cursor + 10);
		assertEquals(false, json.readTree(after.getContentAsString()).get("full").asBoolean());
	}

	// The plot file failing to be read was taken for a browser gone: logged at debug, and an empty answer with HTTP 200
	@Test
	public void aPlotFileThatCannotBeReadIsAServerError(@TempDir Path folder) throws Exception {
		String csv = Files.writeString(folder.resolve("plots.csv"), "id,x,y\n1,2,3\n").toString();
		LocalPropertiesService properties = mock(LocalPropertiesService.class);
		when(properties.getCsvFile()).thenReturn(csv);
		PlotFileIndex plotFileIndex = mock(PlotFileIndex.class);
		when(plotFileIndex.indexOf(csv)).thenThrow(new IOException("locked"));
		LeafletMapController controller = new LeafletMapController();
		ReflectionTestUtils.setField(controller, "localPropertiesService", properties);
		ReflectionTestUtils.setField(controller, "plotFileIndex", plotFileIndex);

		MockHttpServletResponse response = new MockHttpServletResponse();
		controller.plotsGeoJson(response, null);

		assertEquals(500, response.getStatus());
		assertEquals("{\"error\":\"locked\"}", response.getContentAsString());
	}
}
