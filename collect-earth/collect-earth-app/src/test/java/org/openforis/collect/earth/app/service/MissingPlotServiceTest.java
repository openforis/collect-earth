package org.openforis.collect.earth.app.service;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.RETURNS_DEEP_STUBS;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.openforis.idm.metamodel.AttributeDefinition;
import org.springframework.test.util.ReflectionTestUtils;

public class MissingPlotServiceTest {

	@TempDir
	File folder;

	private File csv(String name, String content) throws IOException {
		File file = new File(folder, name);
		Files.write(file.toPath(), content.getBytes(StandardCharsets.UTF_8));
		return file;
	}

	/** A plot file is read as the plots map reads it: a ; file is not one cell a row, which reported it COMPLETE */
	@Test
	public void aSemicolonPlotFileIsReadByItsColumns() throws IOException {
		File plots = csv("plots.csv", "id;lat;lon\n1;41.6;2.2\n");
		List<String[]> rows = new MissingPlotService().getPlotDataByFile(new File[] { plots }).get(plots.getAbsolutePath());
		assertArrayEquals(new String[] { "1", "41.6", "2.2" }, rows.get(1));
	}

	@Test
	public void aFileThatIsNoPlotFileFailsTheCheckInsteadOfBeingComplete() throws IOException {
		File notes = csv("notes.txt", "nothing here\n");
		assertThrows(IllegalArgumentException.class, () -> new MissingPlotService().getPlotDataByFile(new File[] { notes }));
	}

	/** The missing plots under the header of their file: used as the plot file, its columns keep their names */
	@Test
	public void theMissingPlotsFileHasTheHeaderOfThePlotFile() throws IOException {
		MissingPlotService service = new MissingPlotService();
		EarthSurveyService surveys = mock(EarthSurveyService.class, RETURNS_DEEP_STUBS);
		when(surveys.getCollectSurvey().getSchema().getRootEntityDefinitions().get(0).getKeyAttributeDefinitions())
				.thenReturn(Collections.singletonList(mock(AttributeDefinition.class)));
		ReflectionTestUtils.setField(service, "earthSurveyService", surveys);
		String[] header = { "id", "lat", "lon", "round" };
		String[] missing = { "2", "41.6", "2.2", "1" };
		Map<String, List<String[]>> all = Collections.singletonMap("plots.csv", Arrays.asList(header, new String[] { "1", "41.5", "2.1", "1" }, missing));

		File file = service.getMissingPlotFile(Collections.singletonMap("plots.csv", Collections.singletonList(missing)), all);

		assertEquals(Arrays.asList("\"id\",\"lat\",\"lon\",\"round\"", "\"2\",\"41.6\",\"2.2\",\"1\""), Files.readAllLines(file.toPath()));
		file.delete();
	}
}
