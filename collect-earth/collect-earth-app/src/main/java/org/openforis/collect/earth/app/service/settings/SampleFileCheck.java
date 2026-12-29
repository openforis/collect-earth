package org.openforis.collect.earth.app.service.settings;

import java.io.File;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.function.IntSupplier;
import java.util.function.Supplier;
import java.util.stream.Collectors;

import org.apache.commons.lang3.StringUtils;
import org.openforis.collect.earth.app.service.EarthSurveyService;
import org.openforis.collect.earth.app.service.KmlGeneratorService;
import org.openforis.collect.earth.app.view.Messages;
import org.openforis.collect.earth.core.utils.CsvReaderUtils;
import org.openforis.collect.earth.sampler.utils.GeoUtils;
import org.openforis.collect.io.metadata.collectearth.CSVFileValidationResult;
import org.openforis.collect.io.metadata.collectearth.CSVFileValidationResult.ErrorType;
import org.openforis.collect.io.metadata.collectearth.CSVRowValidationResult;
import org.openforis.collect.io.metadata.collectearth.CollectEarthGridTemplateGenerator;
import org.openforis.collect.manager.validation.SurveyValidator.ValidationParameters;
import org.openforis.collect.model.CollectSurvey;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import com.opencsv.CSVReader;

/**
 * What the settings page shows about the plots file the user picked, before it is applied: how many plots it has,
 * its columns against the ones the survey expects, its first rows and where its plots are, and what is wrong with it.
 * The Swing dialog did the same in a table (JPlotCsvTable), with a modal dialog per problem.
 * <p>
 * A blocking problem keeps the settings from being applied, as the dialog disabled its button: a file that is not a
 * CSV, or whose values are wrong. The others, as there, are only shown.
 */
@Service
public class SampleFileCheck {

	/** How many rows the page shows */
	public static final int PREVIEW_ROWS = 20;
	/** How many plots the map of the page draws */
	public static final int MAX_POINTS = 5000;

	private final Logger logger = LoggerFactory.getLogger(SampleFileCheck.class);
	/** The check of Collect against the survey, or null when there is no survey to check against */
	private final Function<File, CSVFileValidationResult> validator;
	private final Supplier<List<String>> expectedHeaders;
	/** How many key columns come before the latitude and the longitude (the survey's key attributes, as KmlGenerator reads them) */
	private final IntSupplier keyColumns;
	/** The id of the survey's coordinate system (GeoUtils.getSurveySrsId), "" for none or no survey */
	private final Supplier<String> surveySrsId;

	/** The message Collect's own check gives a latitude or longitude out of range, which the check here says better */
	private static final String COLLECT_RANGE_MESSAGE = "The latitude of a plot must be between"; //$NON-NLS-1$

	@Autowired
	public SampleFileCheck(EarthSurveyService surveys) {
		this(file -> {
			CollectSurvey survey = surveys.getCollectSurvey();
			if (survey == null) {
				return null;
			}
			ValidationParameters parameters = new ValidationParameters();
			parameters.setValidateOnlyFirstLines(false);
			return new CollectEarthGridTemplateGenerator().validate(file, survey, parameters);
		}, () -> {
			CollectSurvey survey = surveys.getCollectSurvey();
			return survey == null ? Collections.emptyList() : new CollectEarthGridTemplateGenerator().getExpectedHeaders(survey);
		}, () -> {
			// A survey keyed by the plot and the round has its coordinates one column further: read at 1 and 2, every
			// plot had the round as its latitude and the map drew them all on one line
			CollectSurvey survey = surveys.getCollectSurvey();
			return survey == null ? 1 : Math.max(1, survey.getSchema().getRootEntityDefinitions().get(0).getKeyAttributeDefinitions().size());
		}, () -> GeoUtils.getSurveySrsId(surveys.getCollectSurvey()));
	}

	/** For the tests: the check of Collect and the expected headers stood in for, one key column. */
	public SampleFileCheck(Function<File, CSVFileValidationResult> validator, Supplier<List<String>> expectedHeaders) {
		this(validator, expectedHeaders, () -> 1);
	}

	/** For the tests: with the number of key columns before the coordinates. */
	public SampleFileCheck(Function<File, CSVFileValidationResult> validator, Supplier<List<String>> expectedHeaders, IntSupplier keyColumns) {
		this(validator, expectedHeaders, keyColumns, () -> ""); //$NON-NLS-1$
	}

	/** For the tests: with the survey's coordinate system as well. */
	public SampleFileCheck(Function<File, CSVFileValidationResult> validator, Supplier<List<String>> expectedHeaders, IntSupplier keyColumns,
			Supplier<String> surveySrsId) {
		this.validator = validator;
		this.expectedHeaders = expectedHeaders;
		this.keyColumns = keyColumns;
		this.surveySrsId = surveySrsId;
	}

	/**
	 * @return {@code {exists, plots, expectedColumns, foundColumns, rows, points, problems: [{code, message, blocking,
	 *         details}]}}: the rows are the first PREVIEW_ROWS, the points the (latitude, longitude) of the first
	 *         MAX_POINTS plots and pointIds their plots' ids (the keys joined by ","), the found columns the header row
	 *         when the file has one
	 */
	public Map<String, Object> check(String path) {
		Map<String, Object> answer = new LinkedHashMap<>();
		List<Map<String, Object>> problems = new ArrayList<>();
		File file = new File(StringUtils.trimToEmpty(path));
		boolean exists = !path.trim().isEmpty() && file.isFile();
		answer.put("exists", exists);
		answer.put("expectedColumns", expectedHeaders.get());
		if (!exists) {
			problems.add(problem("missing", Messages.getString("SettingsPage.sampleFile.missing"), true, null));
			answer.put("plots", 0);
			answer.put("foundColumns", Collections.emptyList());
			answer.put("rows", Collections.emptyList());
			answer.put("points", Collections.emptyList());
			answer.put("pointIds", Collections.emptyList());
			answer.put("problems", problems);
			return answer;
		}
		String srsId = StringUtils.defaultString(surveySrsId.get());
		boolean wgs84Survey = GeoUtils.isUsingWGS84(srsId);
		if (!wgs84Survey) {
			// No plot file can be shown in this project: said once, rather than every plot as out of range
			problems.add(problem("notWgs84Survey", KmlGeneratorService.notWgs84SurveyMessage(srsId, false), true, null));
		}
		boolean outOfRange = read(file, answer, problems, wgs84Survey);
		CSVFileValidationResult validation = null;
		boolean nothing = Integer.valueOf(0).equals(answer.get("plots")) && answer.get("foundColumns") instanceof List
				&& ((List<?>) answer.get("foundColumns")).isEmpty();
		if (nothing) {
			// No header and no plot (a cloud project's my-plots.csv before any plot is given): nothing to check against
			// the survey, whose check fails on it with a NullPointerException (reported to Sentry)
			if (problems.stream().noneMatch(p -> Boolean.TRUE.equals(p.get("blocking")))) {
				problems.add(problem("empty", Messages.getString("SettingsPage.sampleFile.empty"), true, null));
			}
		} else {
			try {
				validation = validator.apply(file);
			} catch (RuntimeException e) {
				logger.error("The plots file could not be checked against the survey: " + file, e);
			}
		}
		if (validation != null && !validation.isSuccessful() && !isAboutSize(validation)
				&& !(outOfRange && onlyAboutTheRange(validation))) {
			problems.add(problemOf(validation));
		}
		Map<String, Object> tooMany = tooManyPlots(answer.get("plots") instanceof Integer ? (Integer) answer.get("plots") : 0);
		if (tooMany != null) {
			problems.add(tooMany);
		}
		answer.put("problems", problems);
		return answer;
	}

	/**
	 * The rows, the points and the header; a file the CSV reader cannot read as one is a blocking problem, and so are
	 * plots whose latitude or longitude cannot be WGS84 degrees (checked when the survey is WGS84; otherwise its system
	 * is the problem), named by their ids, a few at most, and marked in the rows shown.
	 *
	 * @return whether plots out of the range of degrees were found
	 */
	private boolean read(File file, Map<String, Object> answer, List<Map<String, Object>> problems, boolean checkRange) {
		List<String> foundColumns = Collections.emptyList();
		List<List<String>> rows = new ArrayList<>();
		List<List<Double>> points = new ArrayList<>();
		// The id of each point's plot (its keys joined by ",", as the plots map and the records name it), for the map's click
		List<String> pointIds = new ArrayList<>();
		int plots = 0;
		int lat = keyColumns.getAsInt();
		int notWgs84 = 0;
		List<String> notWgs84Ids = new ArrayList<>();
		List<Map<String, Object>> notWgs84Cells = new ArrayList<>();
		try (CSVReader reader = CsvReaderUtils.getCsvReader(file.getAbsolutePath())) {
			String[] line;
			boolean first = true;
			while ((line = reader.readNext()) != null) {
				if (CsvReaderUtils.onlyEmptyCells(line)) {
					continue;
				}
				if (first && isHeader(line, lat)) {
					foundColumns = Arrays.asList(line);
					first = false;
					continue;
				}
				first = false;
				plots++;
				if (rows.size() < PREVIEW_ROWS) {
					rows.add(Arrays.asList(line));
				}
				if (line.length > lat + 1 && (checkRange || points.size() < MAX_POINTS)) {
					Double latitude = number(line[lat]);
					Double longitude = number(line[lat + 1]);
					if (latitude != null && longitude != null) {
						if (points.size() < MAX_POINTS) {
							points.add(Arrays.asList(latitude, longitude));
							pointIds.add(plotIdOf(line, lat));
						}
						if (checkRange && !GeoUtils.isInWgs84Range(latitude, longitude)) {
							notWgs84++;
							if (notWgs84Ids.size() < KmlGeneratorService.NOT_WGS84_IDS_NAMED) {
								notWgs84Ids.add(plotIdOf(line, lat));
							}
							if (plots <= PREVIEW_ROWS) {
								if (latitude < -90 || latitude > 90) {
									notWgs84Cells.add(cell(plots, lat + 1));
								}
								if (longitude < -180 || longitude > 180) {
									notWgs84Cells.add(cell(plots, lat + 2));
								}
							}
						}
					}
				}
			}
		} catch (IllegalArgumentException e) {
			// CsvReaderUtils found no separator that gives the columns of a plot: not a plots file
			problems.add(problem("INVALID_FILE_TYPE", Messages.getString("JPlotCsvTable.expectedFileType"), true, null));
		} catch (Exception e) {
			logger.error("The plots file could not be read: " + file, e);
			problems.add(problem("unreadable", Messages.getString("JPlotCsvTable.expectedFileType"), true, e.getMessage()));
		}
		if (plots == 0 && problems.isEmpty()) {
			problems.add(problem("noRows", Messages.getString("JPlotCsvTable.noPlotInfo"), false, null));
		}
		if (notWgs84 > 0) {
			problems.add(problem("notWgs84Plots", KmlGeneratorService.notWgs84PlotsMessage(notWgs84, notWgs84Ids, false), true, notWgs84Cells));
		}
		answer.put("plots", plots);
		answer.put("foundColumns", foundColumns);
		answer.put("rows", rows);
		answer.put("points", points);
		answer.put("pointIds", pointIds);
		return notWgs84 > 0;
	}

	/** A cell for the page to mark in the rows it shows, row and column from 1 (as rowsOf gives them) */
	private static Map<String, Object> cell(int row, int column) {
		Map<String, Object> cell = new LinkedHashMap<>();
		cell.put("row", row);
		cell.put("column", column);
		cell.put("message", null);
		return cell;
	}

	/**
	 * Whether all Collect found wrong is latitudes and longitudes out of range (which it checks for an EPSG:4326 survey,
	 * in English): the problem said here already, with what to do
	 */
	private static boolean onlyAboutTheRange(CSVFileValidationResult validation) {
		if (validation.getErrorType() != ErrorType.INVALID_VALUES_IN_CSV || validation.getRowValidations() == null
				|| validation.getRowValidations().isEmpty()) {
			return false;
		}
		for (CSVRowValidationResult row : validation.getRowValidations()) {
			if (row.getMessage() == null || !row.getMessage().startsWith(COLLECT_RANGE_MESSAGE)) {
				return false;
			}
		}
		return true;
	}

	/** A first row whose latitude or longitude is not a number is the header, whatever its first cell says. */
	private static boolean isHeader(String[] line, int lat) {
		return line.length > lat + 1 && (number(line[lat]) == null || number(line[lat + 1]) == null);
	}

	private static Double number(String cell) {
		try {
			return Double.valueOf(cell.trim());
		} catch (NumberFormatException e) {
			return null;
		}
	}

	/**
	 * The plots a plot file is meant to have at most, more than enough for nearly every survey; past it a warning says so,
	 * and the file is still used. The plots map loads an index of the plots (a few bytes each) and a plot's shape only
	 * when it is opened (LeafletMapController), so it was measured to work with 500,000 plots, more slowly. Collect's own
	 * limits (2,000 plots, a warning) were Google Earth Pro's, which drew every plot of a KML at once.
	 */
	static final int MAX_PLOTS_TESTED = 40_000;

	/** A warning for a plot file of more plots than MAX_PLOTS_TESTED, which is still used; null for one of fewer. */
	static Map<String, Object> tooManyPlots(int plots) {
		return plots > MAX_PLOTS_TESTED
				? problem("tooManyPlots", String.format(Messages.getString("JPlotCsvTable.tooLargeWarning"), plots, MAX_PLOTS_TESTED), false, null)
				: null;
	}

	/** Collect's warnings about the number of plots, which were Google Earth Pro's limits (see MAX_PLOTS_TESTED) */
	private static boolean isAboutSize(CSVFileValidationResult validation) {
		return validation.getErrorType() == ErrorType.INVALID_NUMBER_OF_PLOTS_WARNING
				|| validation.getErrorType() == ErrorType.INVALID_NUMBER_OF_PLOTS_TOO_LARGE;
	}

	/** The problem Collect found, said as JPlotCsvTable said it, blocking when it kept the dialog from applying. */
	private static Map<String, Object> problemOf(CSVFileValidationResult validation) {
		String code = validation.getErrorType().name();
		switch (validation.getErrorType()) {
		case INVALID_FILE_TYPE:
		case INVALID_NUMBER_OF_COLUMNS:
			return problem(code, Messages.getString("JPlotCsvTable.expectedFileType"), true, null);
		case INVALID_HEADERS:
			return problem(code, String.format(Messages.getString("JPlotCsvTable.expectedColumns"), validation.getExpectedHeaders()), false, null);
		case INVALID_VALUES_IN_CSV:
			return problem(code, Messages.getString("JPlotCsvTable.contentIncorrect"), true, rowsOf(validation));
		default:
			return problem(code, StringUtils.defaultIfBlank(validation.getMessage(), code), false, null);
		}
	}

	/** Which cells are wrong, for the page to mark them in the rows it shows: {row, column, message}, row and column from 1. */
	private static List<Map<String, Object>> rowsOf(CSVFileValidationResult validation) {
		List<Map<String, Object>> cells = new ArrayList<>();
		if (validation.getRowValidations() == null) {
			return cells;
		}
		for (CSVRowValidationResult row : validation.getRowValidations()) {
			Map<String, Object> cell = new LinkedHashMap<>();
			cell.put("row", row.getRowNumber());
			cell.put("column", row.getColumnPosition());
			cell.put("message", row.getMessage());
			cells.add(cell);
		}
		return cells;
	}

	private static Map<String, Object> problem(String code, String message, boolean blocking, Object details) {
		Map<String, Object> problem = new LinkedHashMap<>();
		problem.put("code", code);
		problem.put("message", message);
		problem.put("blocking", blocking);
		problem.put("details", details);
		return problem;
	}

	/** Whether a problem that keeps the settings from being applied was found. */
	public static boolean isBlocking(Map<String, Object> check) {
		return blockingMessage(check) != null;
	}

	/** The message of the first problem that keeps the settings from being applied; null when there is none */
	@SuppressWarnings("unchecked")
	public static String blockingMessage(Map<String, Object> check) {
		for (Map<String, Object> problem : (List<Map<String, Object>>) check.get("problems")) {
			if (Boolean.TRUE.equals(problem.get("blocking"))) {
				return String.valueOf(problem.get("message"));
			}
		}
		return null;
	}

	/** A plot's id: its keys, trimmed as KmlGenerator reads them, joined by "," (as the plots map and the records name it) */
	private static String plotIdOf(String[] line, int keys) {
		return Arrays.stream(line, 0, Math.min(keys, line.length)).map(String::trim).collect(Collectors.joining(",")); //$NON-NLS-1$
	}
}
