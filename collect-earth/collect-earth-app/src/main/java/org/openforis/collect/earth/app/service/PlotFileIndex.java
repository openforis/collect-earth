package org.openforis.collect.earth.app.service;

import java.io.File;
import java.io.IOException;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Predicate;

import org.apache.commons.text.StringEscapeUtils;
import org.openforis.collect.earth.app.service.notices.Notice;
import org.openforis.collect.earth.app.service.notices.NoticeService;
import org.openforis.collect.earth.core.utils.CsvReaderUtils;
import org.openforis.collect.earth.sampler.model.SimplePlacemarkObject;
import org.openforis.collect.earth.sampler.processor.KmlGenerator;
import org.openforis.collect.earth.sampler.utils.NotWgs84Exception;
import org.openforis.collect.model.CollectSurvey;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.opencsv.CSVReader;

/**
 * The plot file, read once for everything that looks a plot up (the plots map's list, a plot opened, the statuses, the
 * generated form's plot values): each plot's id, label, place and row, kept against the file and the plot settings. A
 * plot's shape is made from its row when it is asked for (a plot is some 8 KB of geometry with its sample points), so
 * 500,000 plots are read in seconds and held in a few hundred MB at most.
 */
@Component
public class PlotFileIndex {

	@Autowired
	EarthSurveyService earthSurveyService;

	@Autowired
	KmlGeneratorService kmlGeneratorService;

	/** Where the plots of the file that are not WGS84 degrees are said; null in the tests that do not look */
	@Autowired(required = false)
	NoticeService notices;

	private final Logger logger = LoggerFactory.getLogger(PlotFileIndex.class);
	private final ObjectMapper json = new ObjectMapper();

	/** The plot file read once, against its path, last change and the plot settings (see {@link #indexOf}). */
	private volatile PlotIndex cachedIndex;

	/** "path@stamp" of the plot file whose plots out of the WGS84 range were last said: said once per file, not per read */
	private String notWgs84Said;

	/**
	 * "path@lastModified:length" of the plot file, "" when there is none (LeafletMapController.plotsVersion): a file
	 * replaced within the same second (Collect Earth's copy of a cloud person's plots) still changes it.
	 */
	static String plotsVersion(String csvFile) {
		if (csvFile == null || csvFile.trim().isEmpty()) {
			return "";
		}
		File csv = new File(csvFile);
		return csv.exists() ? csvFile + "@" + stampOf(csv) : "";
	}

	/** The file's date and size, taken before it is read: a file replaced while it is read is read again next time */
	static String stampOf(File csv) {
		return csv.lastModified() + ":" + csv.length(); //$NON-NLS-1$
	}

	/**
	 * The plot file read, kept against its path and last change: concurrent first requests (the list, the statuses)
	 * read it once. Each row is made into a plot only for its id, label and place, which every plot shape gives
	 * without its sample points.
	 */
	public synchronized PlotIndex indexOf(String csvFile) throws Exception {
		File csv = new File(csvFile);
		String stamp = stampOf(csv);
		PlotIndex index = cachedIndex;
		// Kept while the plot file is the same and so are the plot settings (the shape, its distances, the CRS): with
		// another shape the plots have other outlines, and in another CRS other places
		String settings = kmlGeneratorService.plotShapeSettings();
		if (index != null && csvFile.equals(index.csvPath) && stamp.equals(index.stamp) && settings.equals(index.settings)) {
			return index;
		}
		KmlGenerator kmlGenerator = kmlGeneratorService.getKmlGenerator();
		if (kmlGenerator == null) {
			throw new IllegalStateException("The plot settings cannot make the plots' shape");
		}
		List<String> notWgs84Ids = new java.util.ArrayList<>();
		int[] notWgs84 = { 0 };
		index = read(csvFile, stamp, settings, kmlGenerator, notWgs84, notWgs84Ids);
		cachedIndex = index;
		sayNotWgs84(csvFile + "@" + stamp, notWgs84[0], notWgs84Ids);
		return index;
	}

	/**
	 * A plot file read apart and not kept: the plot of "Jump to plot" (PracticePlotService), a file of its own, which must
	 * not take the place of the plot file's index the plots map reads (only one is kept).
	 */
	public PlotIndex readApart(String csvFile) throws Exception {
		KmlGenerator kmlGenerator = kmlGeneratorService.getKmlGenerator();
		if (kmlGenerator == null) {
			throw new IllegalStateException("The plot settings cannot make the plots' shape");
		}
		return read(csvFile, stampOf(new File(csvFile)), kmlGeneratorService.plotShapeSettings(), kmlGenerator, new int[1], new java.util.ArrayList<>());
	}

	/** The plot file's rows made into plots; those out of the WGS84 range counted in notWgs84[0], a few of their ids kept */
	private PlotIndex read(String csvFile, String stamp, String settings, KmlGenerator kmlGenerator, int[] notWgs84, List<String> notWgs84Ids) throws Exception {
		List<String> ids = new java.util.ArrayList<>();
		List<String> labels = new java.util.ArrayList<>();
		List<double[]> places = new java.util.ArrayList<>();
		List<String[]> rows = new java.util.ArrayList<>();
		Map<String, Integer> position = new java.util.HashMap<>();
		String[] headerRow = null;
		try (CSVReader reader = CsvReaderUtils.getCsvReader(csvFile)) {
			String[] csvRow;
			while ((csvRow = reader.readNext()) != null) {
				// The first row names the columns. Without it the plot properties carried no CSV column ( round,
				// climate, ... ) and the $[EXTRA_*] of the form stayed unsubstituted
				if (headerRow == null) {
					headerRow = csvRow;
				}
				try {
					SimplePlacemarkObject plot = kmlGenerator.getPlotObject(csvRow, headerRow, earthSurveyService.getCollectSurvey(), false);
					String id = plot.getPlacemarkId();
					double[] place = { Double.parseDouble(plot.getCoord().getLatitude()), Double.parseDouble(plot.getCoord().getLongitude()) };
					String label = plot.getVisiblePlacemarkId() != null && !plot.getVisiblePlacemarkId().equals(id) ? plot.getVisiblePlacemarkId() : null;
					Integer known = position.get(id);
					if (known != null) {
						// A plot twice keeps the place it first had, with its last row (as the map always showed it)
						labels.set(known, label);
						places.set(known, place);
						rows.set(known, csvRow);
						continue;
					}
					position.put(id, ids.size());
					ids.add(id);
					labels.add(label);
					places.add(place);
					rows.add(csvRow);
				} catch (NotWgs84Exception notWgs84Error) {
					// A survey in another system refuses every row: that is said once when the project's files are
					// prepared (KmlGeneratorService.checkCoordinateSystem). A plot out of the range of degrees is said below
					if (!notWgs84Error.isAboutTheSurvey()) {
						notWgs84[0]++;
						if (notWgs84Ids.size() < KmlGeneratorService.NOT_WGS84_IDS_NAMED) {
							notWgs84Ids.add(notWgs84Error.getPlotId());
						}
					}
					logger.debug("Plot not in WGS84: {}", notWgs84Error.getMessage());
				} catch (Exception rowError) {
					// header row or malformed row - skipped
					logger.debug("Skipping CSV row: {}", (Object) csvRow);
				}
			}
		}
		return new PlotIndex(csvFile, stamp, settings, kmlGenerator, headerRow, ids, labels, places, rows, position, json);
	}

	/**
	 * The plots left out of the plots map as their coordinates are not WGS84 degrees, said as a notice: once per plot
	 * file (and change of it), not each time the plot settings make it read again, with a few of their ids.
	 */
	private void sayNotWgs84(String file, int count, List<String> someIds) {
		if (count == 0 || notices == null || file.equals(notWgs84Said)) {
			return;
		}
		notWgs84Said = file;
		logger.warn("{} plots of {} are not WGS84 degrees and are not shown, among them {}", count, file, someIds); //$NON-NLS-1$
		notices.post(new Notice("server", Notice.WARNING, "Collect Earth", KmlGeneratorService.notWgs84PlotsMessage(count, someIds, true)).html()); //$NON-NLS-1$ //$NON-NLS-2$
	}

	/** The plot file read: each plot's id, label, place and row, and the index's answer. */
	public static final class PlotIndex {
		public final String csvPath;
		/** The file's date and size when it was read ({@link PlotFileIndex#stampOf}) */
		public final String stamp;
		public final String settings;
		/** The plot shape's generator, which reads the whole plot file to be chosen (KmlGeneratorService.getKmlGenerator) */
		public final KmlGenerator generator;
		public final String[] header;
		public final String[] ids;
		public final double[] latitudes;
		public final double[] longitudes;
		public final String[][] rows;
		public final Map<String, Integer> position;
		public final Set<String> idSet;
		public final String json;

		public PlotIndex(String csvPath, String stamp, String settings, KmlGenerator generator, String[] header, List<String> ids, List<String> labels, List<double[]> places,
				List<String[]> rows, Map<String, Integer> position, com.fasterxml.jackson.databind.ObjectMapper mapper) throws IOException {
			this.csvPath = csvPath;
			this.stamp = stamp;
			this.settings = settings;
			this.generator = generator;
			this.header = header;
			this.ids = ids.toArray(new String[0]);
			this.rows = rows.toArray(new String[0][]);
			this.position = position;
			this.idSet = new HashSet<>(ids);
			this.latitudes = new double[places.size()];
			this.longitudes = new double[places.size()];
			for (int i = 0; i < places.size(); i++) {
				latitudes[i] = places.get(i)[0];
				longitudes[i] = places.get(i)[1];
			}
			Map<String, Object> answer = new LinkedHashMap<>();
			answer.put("plots", csvPath + "@" + stamp); // the file as it was read, not as it is now (it may have been replaced meanwhile)
			answer.put("ids", this.ids);
			answer.put("labels", labels);
			answer.put("latitudes", latitudes);
			answer.put("longitudes", longitudes);
			this.json = mapper.writeValueAsString(answer);
		}

		/**
		 * The place ("latitude,longitude") then the values of the "from CSV" attributes of the plot of row {@code at}, as
		 * the form reads them (SurveyFormController, and the practice plot's file: PracticePlotService)
		 */
		public String[] rowValues(int at, CollectSurvey survey) throws Exception {
			SimplePlacemarkObject plot = generator.getPlotObject(rows[at], null, survey, false);
			String[] extraColumns = plot.getExtraColumns() == null ? new String[0] : plot.getExtraColumns();
			String[] values = new String[extraColumns.length + 1];
			values[0] = plot.getCoord() == null ? null : plot.getCoord().getLatitude() + "," + plot.getCoord().getLongitude(); //$NON-NLS-1$
			for (int i = 0; i < extraColumns.length; i++) {
				// getPlotObject escapes them for the KML
				values[i + 1] = StringEscapeUtils.unescapeXml(extraColumns[i]);
			}
			return values;
		}

		/**
		 * The position of the plot the plots map goes to after `id` once it is submitted (nextUnfinished in the frontend's
		 * plots.ts): the next one in the plot file that is not submitted, from the start again after the last. Null when
		 * `id` is not in the file, or no other plot is unfinished among the first `maxChecks` looked at: each check may
		 * read a record (`submitted`), and a project nearly done is not read through for a warm-up.
		 */
		public Integer nextUnfinishedOf(String id, Predicate<String> submitted, int maxChecks) {
			Integer at = id == null ? null : position.get(id);
			if (at == null) {
				return null;
			}
			for (int step = 1; step < ids.length && step <= maxChecks; step++) {
				int i = (at + step) % ids.length;
				if (!submitted.test(ids[i])) {
					return i;
				}
			}
			return null;
		}

		/** The plots within `radiusMeters` of the plot at `at`, itself included, the nearest first, at most `limit`. */
		public List<Integer> near(int at, double radiusMeters, int limit) {
			double cosLat = Math.cos(Math.toRadians(latitudes[at]));
			List<double[]> found = new java.util.ArrayList<>();
			for (int i = 0; i < ids.length; i++) {
				double dy = (latitudes[i] - latitudes[at]) * METERS_PER_DEGREE;
				double dx = GoogleEarthWebUrls.wrapLongitude(longitudes[i] - longitudes[at]) * METERS_PER_DEGREE * cosLat;
				double d = Math.hypot(dx, dy);
				if (d <= radiusMeters) found.add(new double[] { d, i });
			}
			found.sort((a, b) -> Double.compare(a[0], b[0]));
			List<Integer> out = new java.util.ArrayList<>();
			for (int i = 0; i < found.size() && i < limit; i++) out.add((int) found.get(i)[1]);
			return out;
		}

		/** Metres in a degree of latitude, as the plots map measured it (plots.ts) */
		static final double METERS_PER_DEGREE = 111_320;
	}

}
