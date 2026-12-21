package org.openforis.collect.earth.app.service.tools;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Collectors;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.openforis.collect.earth.app.service.LocalPropertiesService;
import org.openforis.collect.earth.app.service.LocalPropertiesService.EarthProperty;

/** Project > Switch plot file: the plot files the project file brought, and the switch to one of them. */
public class ProjectPlotFilesTest {

	private final LocalPropertiesService properties = mock(LocalPropertiesService.class);
	private final AtomicInteger reloads = new AtomicInteger();
	private final Map<String, Map<String, Object>> checks = new LinkedHashMap<>();
	private ProjectPlotFiles plotFiles;
	private File project;

	@BeforeEach
	public void setUp(@TempDir Path temp) throws Exception {
		project = temp.resolve("project").toFile();
		new File(project, "grids").mkdirs();
		new File(project, "earthFiles").mkdirs();
		write("plots_4km.csv", "id,lat,lon\n1,1,1\n2,2,2\n\n");
		write("grids/plots_2km.csv", "id,lat,lon\n1,1,1\n2,2,2\n3,3,3\n4,4,4\n");
		write("training.ced", "id,lat,lon\n9,9,9\n");
		write("earthFiles/notPlots.csv", "a,b\n");
		write("placemark.idm.xml", "<survey/>");
		when(properties.getProjectFolder()).thenReturn(project.getAbsolutePath());
		when(properties.getCsvFile()).thenReturn(new File(project, "plots_4km.csv").getAbsolutePath());
		plotFiles = new ProjectPlotFiles(properties, path -> checks.getOrDefault(path, check(false, "")), reloads::incrementAndGet);
	}

	private void write(String name, String content) throws Exception {
		Files.write(new File(project, name).toPath(), content.getBytes(StandardCharsets.UTF_8));
	}

	private static Map<String, Object> check(boolean blocking, String message) {
		Map<String, Object> problem = new LinkedHashMap<>();
		problem.put("blocking", blocking);
		problem.put("message", message);
		Map<String, Object> check = new LinkedHashMap<>();
		check.put("problems", blocking ? Collections.singletonList(problem) : Collections.emptyList());
		return check;
	}

	@SuppressWarnings("unchecked")
	private List<Map<String, Object>> files() {
		return (List<Map<String, Object>>) plotFiles.list().get("files");
	}

	@Test
	public void listsTheProjectsCsvAndCedFilesWithTheirRowsAndTheOneInUse() {
		List<Map<String, Object>> files = files();
		// the project's folder first, then its folders' (not the balloon's files)
		assertEquals(List.of("plots_4km.csv", "training.ced", "grids/plots_2km.csv"), files.stream().map(f -> f.get("name")).collect(Collectors.toList()));
		assertEquals(List.of(2L, 1L, 4L), files.stream().map(f -> f.get("rows")).collect(Collectors.toList()));
		assertEquals(List.of(true, false, false), files.stream().map(f -> f.get("current")).collect(Collectors.toList()));
	}

	@Test
	public void switchesToAnotherOfTheProjectsFilesAndReloadsThePlots() throws Exception {
		String grid = new File(project, "grids/plots_2km.csv").getAbsolutePath();
		Map<String, Object> answer = plotFiles.choose(grid);
		assertEquals(true, answer.get("changed"));
		verify(properties).setValue(EarthProperty.SAMPLE_FILE, grid);
		assertEquals(1, reloads.get());
		// the one in use already: nothing to do
		when(properties.getCsvFile()).thenReturn(grid);
		assertEquals(false, plotFiles.choose(grid).get("changed"));
		assertEquals(1, reloads.get());
	}

	@Test
	public void refusesAFileOfNoProjectAndOneTheSettingsWouldRefuse(@TempDir Path elsewhere) throws Exception {
		File outside = elsewhere.resolve("other.csv").toFile();
		Files.write(outside.toPath(), "id,lat,lon\n1,1,1\n".getBytes(StandardCharsets.UTF_8));
		assertThrows(ProjectPlotFiles.RefusedException.class, () -> plotFiles.choose(outside.getAbsolutePath()));
		assertThrows(ProjectPlotFiles.RefusedException.class, () -> plotFiles.choose(new File(project, "earthFiles/notPlots.csv").getAbsolutePath()));
		assertThrows(ProjectPlotFiles.RefusedException.class, () -> plotFiles.choose(null));
		String ced = new File(project, "training.ced").getAbsolutePath();
		checks.put(ced, check(true, "The columns are not the survey's"));
		ProjectPlotFiles.RefusedException refused = assertThrows(ProjectPlotFiles.RefusedException.class, () -> plotFiles.choose(ced));
		assertEquals("The columns are not the survey's", refused.getMessage());
		verify(properties, never()).setValue(eq(EarthProperty.SAMPLE_FILE), any());
		assertEquals(0, reloads.get());
	}

	@Test
	public void noProjectNoFiles() {
		when(properties.getProjectFolder()).thenReturn(null);
		assertEquals(Collections.emptyList(), files());
	}
}
