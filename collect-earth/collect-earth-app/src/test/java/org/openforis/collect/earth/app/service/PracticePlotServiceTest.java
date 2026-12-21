package org.openforis.collect.earth.app.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.openforis.collect.earth.app.service.cloud.CloudApiClient;
import org.openforis.collect.earth.core.model.PlacemarkLoadResult;
import org.openforis.collect.earth.sampler.model.SimplePlacemarkObject;
import org.openforis.collect.earth.sampler.processor.KmlGenerator;
import org.openforis.collect.model.CollectRecord;
import org.openforis.collect.model.CollectSurvey;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/** "Jump to plot": a plot opened to show and practise on, whose form stores and sends nothing. */
public class PracticePlotServiceTest {

	private final ObjectMapper json = new ObjectMapper();
	private final LocalPropertiesService properties = mock(LocalPropertiesService.class);
	private final PlotFileIndex plotFileIndex = mock(PlotFileIndex.class);
	private final AbstractEarthSurveyService surveys = mock(AbstractEarthSurveyService.class);
	private final CloudApiClient api = mock(CloudApiClient.class);
	private final KmlGenerator generator = mock(KmlGenerator.class);
	private PracticePlotService service;
	private File folder;

	@BeforeEach
	public void setUp(@TempDir Path temp) throws Exception {
		folder = temp.resolve("practice").toFile();
		service = new PracticePlotService(properties, plotFileIndex, surveys, api, folder);
		when(surveys.getCollectSurvey()).thenReturn(mock(CollectSurvey.class));
		when(generator.getPlotObject(any(), any(), any(), anyBoolean())).thenAnswer(a -> {
			String[] row = a.getArgument(0);
			return new SimplePlacemarkObject(new double[] { Double.parseDouble(row[2]), Double.parseDouble(row[3]) }, row[0] + "," + row[1]);
		});
		// The practice plot's file read apart: what it holds, made into an index
		when(plotFileIndex.readApart(any())).thenAnswer(a -> indexOf(new File((String) a.getArgument(0))));
	}

	private PlotFileIndex.PlotIndex indexOf(File csv) throws Exception {
		List<String> lines = Files.readAllLines(csv.toPath(), StandardCharsets.UTF_8);
		String[] header = lines.get(0).split(",");
		String[] row = lines.get(lines.size() - 1).split(",");
		String id = row[0] + "," + row[1];
		Map<String, Integer> position = new HashMap<>();
		position.put(id, 0);
		return new PlotFileIndex.PlotIndex(csv.getPath(), "", "", generator, header, Collections.singletonList(id), Collections.singletonList(null),
				Collections.singletonList(new double[] { Double.parseDouble(row[2]), Double.parseDouble(row[3]) }), Collections.singletonList(row), position, json);
	}

	private JsonNode cloudAnswer(String csv, String... operators) {
		StringBuilder answers = new StringBuilder("[");
		for (int i = 0; i < operators.length; i++) {
			if (i > 0) answers.append(',');
			answers.append("{\"operator\":\"").append(operators[i]).append("\",\"submitted\":").append(i == 0).append(",\"modifiedOn\":").append(1000 + i)
					.append(",\"xml\":\"<plot by='").append(operators[i]).append("'/>\"}");
		}
		try {
			return json.readTree("{\"plot\":\"3,1\",\"csv\":" + json.writeValueAsString(csv) + ",\"answers\":" + answers + "],\"toDo\":false}");
		} catch (Exception e) {
			throw new IllegalStateException(e);
		}
	}

	@Test
	public void aCloudPlotOpensFromTheServerWithItsAnswersAndStartsFromTheFirst() throws Exception {
		when(properties.isCloudSyncEnabled()).thenReturn(true);
		String csv = "id,round,lat,lon,elevation\n3,1,-10,22,300\n";
		when(api.practicePlot(any(), eq("3"))).thenReturn(cloudAnswer(csv, "ana", "jose"));
		CollectRecord anas = mock(CollectRecord.class);
		when(surveys.parseDetachedRecord("<plot by='ana'/>")).thenReturn(anas);
		PlacemarkLoadResult loaded = new PlacemarkLoadResult();
		when(surveys.loadDetachedRecord(anas)).thenReturn(loaded);

		Map<String, Object> opened = service.open(" 3 ");
		assertEquals("3,1", opened.get("id"));
		assertEquals(0, opened.get("startedFrom"));
		assertEquals(false, opened.get("toDo"));
		@SuppressWarnings("unchecked")
		List<Map<String, Object>> answers = (List<Map<String, Object>>) opened.get("answers");
		assertEquals(Arrays.asList("ana", "jose"), Arrays.asList(answers.get(0).get("operator"), answers.get(1).get("operator")));
		// never the answers' XML to the page
		assertFalse(answers.get(0).containsKey("xml"));
		assertEquals(csv, new String(Files.readAllBytes(service.file().toPath()), StandardCharsets.UTF_8));
		// the form starts from ana's answer, made the person's and not submitted
		verify(surveys).startDetachedRecord(anas);
		assertSame(loaded, service.load("3,1"));
		// and the plot's values come from its own file, not the plot file's
		assertEquals("-10,22", service.rowValues("3,1")[0]);
	}

	@Test
	public void itsFormChangesARecordInMemoryOnlyAndRefusesAnyOtherPlot() throws Exception {
		when(properties.isCloudSyncEnabled()).thenReturn(true);
		when(api.practicePlot(any(), eq("3"))).thenReturn(cloudAnswer("id,round,lat,lon\n3,1,-10,22\n"));
		service.open("3");
		// no answer to start from: the form starts empty, the record made at its first change
		PlacemarkLoadResult empty = service.load("3,1");
		assertFalse(empty.isSuccess());
		CollectRecord made = mock(CollectRecord.class);
		Map<String, String> values = new HashMap<>();
		values.put("collect_code_land_use", "F");
		when(surveys.newDetachedRecord(new String[] { "3", "1" }, values)).thenReturn(made);
		PlacemarkLoadResult saved = new PlacemarkLoadResult();
		saved.setSuccess(true);
		when(surveys.updateDetachedRecord(made, values, true)).thenReturn(saved);
		assertSame(saved, service.save("3,1", values, true));
		// nothing of the local database: the detached record's API only
		verify(surveys, never()).loadRecord(any(String[].class), anyBoolean());
		// another plot's form is refused
		assertFalse(service.save("4,1", values, true).isSuccess());
		assertFalse(service.load("4,1").isSuccess());
		assertTrue(service.rowValues("4,1") == null);
	}

	@Test
	public void anAnswerThatCannotBeReadIsNotStartedFrom() throws Exception {
		when(properties.isCloudSyncEnabled()).thenReturn(true);
		when(api.practicePlot(any(), eq("3"))).thenReturn(cloudAnswer("id,round,lat,lon\n3,1,-10,22\n", "ana"));
		// ana's XML not read (parseDetachedRecord gives null): the form is empty, and does not say it is hers
		assertEquals(-1, service.open("3").get("startedFrom"));
		assertFalse(service.load("3,1").isSuccess());
	}

	@Test
	public void startingAgainFromAnotherAnswerOrEmpty() throws Exception {
		when(properties.isCloudSyncEnabled()).thenReturn(true);
		when(api.practicePlot(any(), eq("3"))).thenReturn(cloudAnswer("id,round,lat,lon\n3,1,-10,22\n", "ana", "jose"));
		CollectRecord joses = mock(CollectRecord.class);
		when(surveys.parseDetachedRecord("<plot by='ana'/>")).thenReturn(mock(CollectRecord.class));
		when(surveys.parseDetachedRecord("<plot by='jose'/>")).thenReturn(joses);
		service.open("3");
		assertTrue(service.startFrom(1));
		verify(surveys).startDetachedRecord(joses);
		assertTrue(service.startFrom(-1));
		assertFalse(service.load("3,1").isSuccess());
		assertFalse(service.startFrom(2));
	}

	@Test
	public void aPlotOfNoPlotFileIsNotFound() throws Exception {
		when(properties.isCloudSyncEnabled()).thenReturn(true);
		when(api.practicePlot(any(), eq("99"))).thenReturn(null);
		assertThrows(PracticePlotService.NotFoundException.class, () -> service.open("99"));
		assertThrows(PracticePlotService.NotFoundException.class, () -> service.open("  "));
	}

	@Test
	public void aLocalProjectsPlotComesFromItsPlotFileWithTheAnswerSavedHere(@TempDir Path temp) throws Exception {
		when(properties.isCloudSyncEnabled()).thenReturn(false);
		File plots = temp.resolve("plots.csv").toFile();
		Files.write(plots.toPath(), "id,round,lat,lon\n2,1,-10,21\n3,1,-10,22\n".getBytes(StandardCharsets.UTF_8));
		when(properties.getCsvFile()).thenReturn(plots.getPath());
		Map<String, Integer> position = new HashMap<>();
		position.put("2,1", 0);
		position.put("3,1", 1);
		PlotFileIndex.PlotIndex all = new PlotFileIndex.PlotIndex(plots.getPath(), "", "", generator, new String[] { "id", "round", "lat", "lon" },
				Arrays.asList("2,1", "3,1"), Arrays.asList(null, null), Arrays.asList(new double[] { -10, 21 }, new double[] { -10, 22 }),
				Arrays.asList(new String[] { "2", "1", "-10", "21" }, new String[] { "3", "1", "-10", "22" }), position, json);
		when(plotFileIndex.indexOf(plots.getPath())).thenReturn(all);
		Map<String, Object> opened = service.open("3,1");
		assertEquals("3,1", opened.get("id"));
		assertEquals(-1, opened.get("startedFrom"));
		assertEquals(Arrays.asList("id,round,lat,lon", "3,1,-10,22"), Files.readAllLines(service.file().toPath(), StandardCharsets.UTF_8));
		verify(api, never()).practicePlot(any(), any());
		assertThrows(PracticePlotService.NotFoundException.class, () -> service.open("9,1"));
	}
}
