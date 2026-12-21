package org.openforis.collect.earth.app.service;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.apache.commons.lang3.StringUtils;
import org.openforis.collect.earth.app.service.cloud.CloudApiClient;
import org.openforis.collect.earth.app.service.cloud.RecordsHereByName;
import org.openforis.collect.earth.app.view.Messages;
import org.openforis.collect.earth.core.model.PlacemarkLoadResult;
import org.openforis.collect.earth.sampler.model.SimplePlacemarkObject;
import org.openforis.collect.earth.sampler.processor.KmlGenerator;
import org.openforis.collect.model.CollectRecord;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.opencsv.CSVWriter;

/**
 * "Jump to plot": any plot of the project, opened to show and discuss it (a mapathon), and practised on in a form that
 * stores and sends nothing. Only the person given the plot assesses it for real, from their own plot list.
 *
 * The plot comes from the plot file here or, in a cloud project, from the server (GET .../plots/:plot/practice, with the
 * answers given to it), and is written as a plot file of its own in the data folder ({@link #file()}), read apart from the
 * plot file's index (PlotFileIndex.readApart) so that the plots map keeps its own. Its record is kept in memory only:
 * never in the local database, which the cloud sync sends, nor on disk. Opening another plot forgets it.
 */
@Component
public class PracticePlotService {

	/** No plot file of the project has the plot */
	public static class NotFoundException extends Exception {
		private static final long serialVersionUID = 1L;

		public NotFoundException(String plot) {
			super("No plot " + plot); //$NON-NLS-1$
		}
	}

	/** An answer given to the plot, to start from */
	static final class Answer {
		final String operator;
		final boolean submitted;
		final long modifiedOn;
		final String xml;

		Answer(String operator, boolean submitted, long modifiedOn, String xml) {
			this.operator = operator;
			this.submitted = submitted;
			this.modifiedOn = modifiedOn;
			this.xml = xml;
		}
	}

	private static final class Practice {
		final String id;
		final PlotFileIndex.PlotIndex index;
		final int at;
		final List<Answer> answers;

		Practice(String id, PlotFileIndex.PlotIndex index, int at, List<Answer> answers) {
			this.id = id;
			this.index = index;
			this.at = at;
			this.answers = answers;
		}
	}

	private final Logger logger = LoggerFactory.getLogger(PracticePlotService.class);
	private final ObjectMapper json = new ObjectMapper();
	private final PlotGeoJsonBuilder geoJsonBuilder = new PlotGeoJsonBuilder();

	private final LocalPropertiesService properties;
	private final PlotFileIndex plotFileIndex;
	private final AbstractEarthSurveyService surveys;
	private final CloudApiClient api;
	private final File folder;

	private Practice current;
	/** The practice plot's record, in memory only; null until the first answer (or when started empty) */
	private CollectRecord record;

	@Autowired
	public PracticePlotService(LocalPropertiesService properties, PlotFileIndex plotFileIndex, AbstractEarthSurveyService surveys,
			@Autowired(required = false) CloudApiClient api) {
		this(properties, plotFileIndex, surveys, api, new File(FolderFinder.getCollectEarthDataFolder(), "practice")); //$NON-NLS-1$
	}

	PracticePlotService(LocalPropertiesService properties, PlotFileIndex plotFileIndex, AbstractEarthSurveyService surveys, CloudApiClient api,
			File folder) {
		this.properties = properties;
		this.plotFileIndex = plotFileIndex;
		this.surveys = surveys;
		this.api = api;
		this.folder = folder;
	}

	/** The plot file of the practice plot (one plot, its header first) */
	public File file() {
		return new File(folder, "practice-plot.csv"); //$NON-NLS-1$
	}

	/**
	 * Opens a plot to practise on, the one before forgotten: {@code id} (as the records name it), {@code feature} (its
	 * geometry and columns, as the plots map's plotDetail), {@code near} (its outline, for Google Earth Web),
	 * {@code answers} (operator, submitted, modifiedOn: the answers given to it, which the form can start from),
	 * {@code toDo} (the person still has it to assess: no answers shown) and {@code startedFrom} (the answer the form
	 * starts from, -1 for none).
	 */
	public synchronized Map<String, Object> open(String typed) throws NotFoundException, Exception {
		String plot = StringUtils.trimToEmpty(typed);
		if (plot.isEmpty()) {
			throw new NotFoundException(plot);
		}
		List<Answer> answers = new ArrayList<>();
		boolean toDo = false;
		File file = file();
		if (!folder.isDirectory() && !folder.mkdirs()) {
			throw new IOException("The folder of the practice plot cannot be made: " + folder); //$NON-NLS-1$
		}
		if (properties.isCloudSyncEnabled() && api != null) {
			JsonNode answer = api.practicePlot(api.cloudDestination(), plot);
			if (answer == null) {
				throw new NotFoundException(plot);
			}
			Files.write(file.toPath(), answer.path("csv").asText("").getBytes(StandardCharsets.UTF_8)); //$NON-NLS-1$ //$NON-NLS-2$
			toDo = answer.path("toDo").asBoolean(false); //$NON-NLS-1$
			for (JsonNode a : answer.path("answers")) { //$NON-NLS-1$
				answers.add(new Answer(a.path("operator").asText(""), a.path("submitted").asBoolean(false), a.path("modifiedOn").asLong(0), //$NON-NLS-1$ //$NON-NLS-2$ //$NON-NLS-3$ //$NON-NLS-4$
						a.path("xml").asText(""))); //$NON-NLS-1$ //$NON-NLS-2$
			}
		} else {
			// A project of this computer: the plot of its plot file, and the answer saved here
			String csvFile = properties.getCsvFile();
			PlotFileIndex.PlotIndex all = csvFile == null || !new File(csvFile).isFile() ? null : plotFileIndex.indexOf(csvFile);
			Integer at = all == null ? null : all.position.get(plot);
			if (at == null) {
				throw new NotFoundException(plot);
			}
			writeRow(file, all.header, all.rows[at]);
			CollectRecord saved = surveys.loadRecord(plot.split(","), false); //$NON-NLS-1$
			if (saved != null) {
				answers.add(new Answer(RecordsHereByName.operatorOf(saved), AbstractEarthSurveyService.isActivelySaved(saved), modifiedOn(saved),
						surveys.detachedRecordXml(saved)));
			}
		}
		PlotFileIndex.PlotIndex index = plotFileIndex.readApart(file.getAbsolutePath());
		if (index.ids.length == 0) {
			throw new NotFoundException(plot);
		}
		// The plot asked for is the file's last row (a file without a header has its first plot written as one)
		int at = index.ids.length - 1;
		current = new Practice(index.ids[at], index, at, answers);
		int startedFrom = answers.isEmpty() ? -1 : 0;
		startFrom(startedFrom);
		Map<String, Object> answer = new LinkedHashMap<>();
		answer.put("id", current.id); //$NON-NLS-1$
		KmlGenerator generator = index.generator;
		SimplePlacemarkObject full = fullPlot(generator, index, at);
		answer.put("feature", json.readTree(geoJsonBuilder.toFeature(full))); //$NON-NLS-1$
		List<double[]> outline = PlotGeoJsonBuilder.outline(full);
		Map<String, Object> near = new LinkedHashMap<>();
		near.put("id", current.id); //$NON-NLS-1$
		near.put("outline", outline == null ? Collections.emptyList() : outline); //$NON-NLS-1$
		answer.put("near", outline == null ? Collections.emptyList() : Collections.singletonList(near)); //$NON-NLS-1$
		List<Map<String, Object>> listed = new ArrayList<>();
		for (Answer a : answers) {
			Map<String, Object> item = new LinkedHashMap<>();
			item.put("operator", a.operator); //$NON-NLS-1$
			item.put("submitted", a.submitted); //$NON-NLS-1$
			item.put("modifiedOn", a.modifiedOn); //$NON-NLS-1$
			listed.add(item);
		}
		answer.put("answers", listed); //$NON-NLS-1$
		answer.put("toDo", toDo); //$NON-NLS-1$
		answer.put("startedFrom", startedFrom); //$NON-NLS-1$
		return answer;
	}

	/** The form of the practice plot starts again from an answer given to it (its index), or empty (-1); false when there is no such answer */
	public synchronized boolean startFrom(int answer) {
		if (current == null || answer >= current.answers.size() || answer < -1) {
			return false;
		}
		record = null;
		if (answer >= 0) {
			CollectRecord parsed = surveys.parseDetachedRecord(current.answers.get(answer).xml);
			if (parsed == null) {
				return false;
			}
			// No longer submitted, and the person's: what they change is theirs, and kept nowhere
			surveys.startDetachedRecord(parsed);
			record = parsed;
		}
		return true;
	}

	/** Whether this is the plot open to practise on */
	public synchronized boolean isOpen(String placemarkId) {
		return current != null && current.id.equals(placemarkId);
	}

	// ---------------------------------------------------------------------------------------------------------------
	// The form: as a plot's, on the record in memory

	public synchronized PlacemarkLoadResult load(String placemarkId) {
		if (!isOpen(placemarkId)) {
			return refused();
		}
		if (record == null) {
			// As a plot never saved: the form starts empty and the record is made at its first change
			PlacemarkLoadResult result = new PlacemarkLoadResult();
			result.setSuccess(false);
			result.setMessage("No answer yet"); //$NON-NLS-1$
			return result;
		}
		return surveys.loadDetachedRecord(record);
	}

	public synchronized PlacemarkLoadResult save(String placemarkId, Map<String, String> values, boolean partial) {
		if (!isOpen(placemarkId)) {
			return refused();
		}
		if (record == null) {
			record = surveys.newDetachedRecord(placemarkId.split(","), values); //$NON-NLS-1$
		}
		return surveys.updateDetachedRecord(record, values, partial);
	}

	public synchronized PlacemarkLoadResult addEntity(String placemarkId, String entityName, Map<String, String> values) {
		if (!isOpen(placemarkId)) {
			return refused();
		}
		if (record == null) {
			record = surveys.newDetachedRecord(placemarkId.split(","), values); //$NON-NLS-1$
		}
		return surveys.addEntityToDetachedRecord(record, entityName);
	}

	public synchronized PlacemarkLoadResult deleteEntity(String placemarkId, String entityName) {
		if (!isOpen(placemarkId) || record == null) {
			return refused();
		}
		return surveys.deleteEntityOfDetachedRecord(record, entityName);
	}

	/**
	 * The practice plot's place ("latitude,longitude") then its values of the "from CSV" attributes, as
	 * SurveyFormController reads a plot's row of the plot file; null for another plot.
	 */
	public synchronized String[] rowValues(String placemarkId) throws Exception {
		if (!isOpen(placemarkId)) {
			return null;
		}
		SimplePlacemarkObject plot = current.index.generator.getPlotObject(current.index.rows[current.at], null, surveys.getCollectSurvey(), false);
		String[] extraColumns = plot.getExtraColumns() == null ? new String[0] : plot.getExtraColumns();
		String[] values = new String[extraColumns.length + 1];
		values[0] = plot.getCoord() == null ? null : plot.getCoord().getLatitude() + "," + plot.getCoord().getLongitude(); //$NON-NLS-1$
		for (int i = 0; i < extraColumns.length; i++) {
			values[i + 1] = org.apache.commons.text.StringEscapeUtils.unescapeXml(extraColumns[i]);
		}
		return values;
	}

	private PlacemarkLoadResult refused() {
		PlacemarkLoadResult result = new PlacemarkLoadResult();
		result.setSuccess(false);
		result.setMessage(Messages.getString("PracticePlot.notOpen")); //$NON-NLS-1$
		logger.info("A form of a plot not open to practise on was refused"); //$NON-NLS-1$
		return result;
	}

	private SimplePlacemarkObject fullPlot(KmlGenerator generator, PlotFileIndex.PlotIndex index, int at) throws Exception {
		SimplePlacemarkObject plot = generator.getPlotObject(index.rows[at], index.header, surveys.getCollectSurvey(), false);
		generator.fillSamplePoints(plot);
		generator.fillExternalLine(plot);
		return plot;
	}

	private static long modifiedOn(CollectRecord record) {
		java.util.Date modified = record.getModifiedDate();
		return modified == null ? 0 : modified.getTime();
	}

	/** The header (when the plot file has one) and the plot's row, as a plot file of its own */
	private static void writeRow(File file, String[] header, String[] row) throws IOException {
		try (Writer out = new OutputStreamWriter(new FileOutputStream(file), StandardCharsets.UTF_8);
				CSVWriter csv = new CSVWriter(out)) {
			if (header != null && header != row) {
				csv.writeNext(header, false);
			}
			csv.writeNext(row, false);
		}
	}
}
