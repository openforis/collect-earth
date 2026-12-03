package org.openforis.collect.earth.sampler.utils;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.stream.Collectors;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import com.opencsv.CSVReader;

/** The Divide CSV tool: every plot written once, or the division failing. */
public class ProduceCsvFilesTest {

	@TempDir
	File folder;

	private File plots(String... lines) throws IOException {
		File file = new File(folder, "plots.csv");
		Files.write(file.toPath(), Arrays.asList(lines), StandardCharsets.UTF_8);
		return file;
	}

	private File divide(File plots, boolean randomize, Integer column, int files) throws IOException {
		return new ProduceCsvFiles(null, plots.getPath(), folder.getPath(), randomize, column, files).divideIntoFiles();
	}

	private static List<String[]> rows(File csv) throws Exception {
		try (CSVReader reader = new CSVReader(Files.newBufferedReader(csv.toPath(), StandardCharsets.UTF_8))) {
			return reader.readAll();
		}
	}

	private static List<String> names(File divided) {
		return Arrays.stream(divided.listFiles()).map(File::getName).sorted().collect(Collectors.toList());
	}

	@Test
	public void theRemainderIsSpreadOverTheFirstFiles() throws Exception {
		File divided = divide(plots("id,lat,long", "1,10,20", "2,10,20", "3,10,20", "4,10,20", "5,10,20", "6,10,20", "7,10,20", ""), false, null, 3);
		assertEquals(Arrays.asList("plots_1.csv", "plots_2.csv", "plots_3.csv"), names(divided));
		// The header in each, then 3, 2 and 2 plots (the blank line is no plot)
		assertEquals(4, rows(new File(divided, "plots_1.csv")).size());
		assertEquals(3, rows(new File(divided, "plots_2.csv")).size());
		assertEquals(3, rows(new File(divided, "plots_3.csv")).size());
	}

	@Test
	public void fewerPlotsThanFilesWriteNoFileOfTheHeaderOnly() throws Exception {
		File divided = divide(plots("id,lat,long", "1,10,20", "2,10,20"), false, null, 5);
		assertEquals(Arrays.asList("plots_1.csv", "plots_2.csv"), names(divided));
	}

	@Test
	public void strataOfTheSameFileNameDoNotOverwriteEachOther() throws Exception {
		File divided = divide(plots("id,lat,long,region", "1,10,20,a/b", "2,10,20,a?b", "3,10,20,A/B", "4,10,20,a?b"), false, 3, 1);
		// in the order of the file, A/B taking a suffix where case is ignored too
		assertEquals(Arrays.asList("A_B_3.csv", "a_b.csv", "a_b_2.csv"), names(divided));
		assertEquals("1", rows(new File(divided, "a_b.csv")).get(1)[0]);
		assertEquals(Arrays.asList("2", "4"), Arrays.asList(rows(new File(divided, "a_b_2.csv")).get(1)[0], rows(new File(divided, "a_b_2.csv")).get(2)[0]));
		assertEquals("3", rows(new File(divided, "A_B_3.csv")).get(1)[0]);
	}

	@Test
	public void aRowWithoutTheColumnFailsTheDivision() throws Exception {
		File plots = plots("id,lat,long,region", "1,10,20,north", "2,10,20");
		assertThrows(IOException.class, () -> divide(plots, false, 3, 1));
	}

	@Test
	public void aFileWithoutHeaderAndDecimalCommasKeepsItsFirstPlot() throws Exception {
		File divided = divide(plots("1;10;20,5", "2;11;21,5"), false, null, 1);
		List<String[]> rows = rows(new File(divided, "plots.csv"));
		// No header taken from the first plot: both plots, once
		assertEquals(2, rows.size());
		assertEquals(Arrays.asList("1", "10", "20,5"), Arrays.asList(rows.get(0)));
	}

	@Test
	public void shufflingKeepsAPolygonOverSeveralLinesWhole() throws Exception {
		List<String> lines = new ArrayList<>();
		lines.add("id,lat,long,polygon");
		for (int i = 1; i <= 20; i++) {
			lines.add(i + ",10,20,\"<Polygon>\n<coordinates>1,2</coordinates>\n</Polygon>\"");
		}
		File divided = divide(plots(lines.toArray(new String[0])), true, null, 1);
		List<String[]> rows = rows(new File(divided, "plots.csv"));
		assertEquals(21, rows.size());
		for (String[] row : rows.subList(1, rows.size())) {
			assertTrue(row[3].startsWith("<Polygon>") && row[3].endsWith("</Polygon>"), String.join(",", row));
		}
	}
}
