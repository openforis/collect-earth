package org.openforis.collect.earth.app.service;

import java.io.BufferedWriter;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStreamWriter;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.text.MessageFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Map.Entry;
import java.util.Set;
import java.util.StringJoiner;

import org.apache.commons.lang3.ArrayUtils;
import org.openforis.collect.earth.app.EarthConstants;
import org.openforis.collect.earth.app.view.Messages;
import org.openforis.collect.earth.core.utils.CsvReaderUtils;
import org.openforis.collect.manager.RecordManager;
import org.openforis.collect.model.CollectRecord;
import org.openforis.collect.model.CollectRecord.Step;
import org.openforis.collect.model.CollectRecordSummary;
import org.openforis.collect.model.RecordFilter;
import org.openforis.idm.metamodel.AttributeDefinition;
import org.openforis.idm.model.BooleanAttribute;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import com.opencsv.CSVReader;
import com.opencsv.exceptions.CsvValidationException;

@Component
public class MissingPlotService {

	@Autowired
	private RecordManager recordManager;

	@Autowired
	private EarthSurveyService earthSurveyService;

	private final Logger logger = LoggerFactory.getLogger(MissingPlotService.class);

	/**
	 * The missing plots as a CSV, under the header of the first plot file that has one: used as the plot file, it names
	 * the columns (round, the $[EXTRA_*] of the form) as the file it came from did.
	 */
	public File getMissingPlotFile(Map<String, List<String[]>> missingPlotData, Map<String, List<String[]>> allPlotData) {

		File tempFile = null;
		try {
			tempFile = File.createTempFile("missingPlots",  ".csv");
			tempFile.deleteOnExit();

			try( BufferedWriter fw = new BufferedWriter(new OutputStreamWriter(  new FileOutputStream( tempFile ), StandardCharsets.UTF_8 ) ) ){
				Set<String> files = missingPlotData.keySet();
				String[] header = null;
				for (String plotFile : files) {
					List<String[]> rows = allPlotData.get(plotFile);
					// The header: a first row whose latitude is not a number
					if (header == null && rows != null && !rows.isEmpty()) {
						String[] first = rows.get(0);
						int keys = getKeys(first).length;
						if (first.length > keys && !isLatitudeANumber(first[keys])) {
							header = first;
							writeRow(fw, header);
						}
					}
					for (String[] plotData : missingPlotData.get(plotFile)) {
						writeRow(fw, plotData);
					}
				}
			}

		} catch (IOException e) {
			logger.error("Error while producing the CSV with the missing plots", e);
			// A truncated file would be saved as if it held every missing plot
			throw new UncheckedIOException(e);
		}

		return tempFile;
	}

	private static void writeRow(BufferedWriter fw, String[] row) throws IOException {
		StringJoiner csvRow = new StringJoiner(",");
		for (String data : row) {
			// Use replace() instead of replaceAll() for literal string replacement
			data = data.replace("\"", "\\\"");
			csvRow.add("\"" + data + "\"");
		}
		fw.write(csvRow.toString());
		fw.write("\n");
	}
	public String getMissingPlotInformation(Map<String, List<String[]>> allPlotDataInFiles, Map<String, List<String[]>> missingPlotDataPerFile ) {

		String missingPlotsText = getTextMissingPlots( missingPlotDataPerFile );

		int totalPlots = 0;
		int missingPlots = 0;
		for (Entry<String, List<String[]>> entry : allPlotDataInFiles.entrySet() ) {
			if( entry.getValue()!=null){
				totalPlots += entry.getValue().size();
				missingPlots += missingPlotDataPerFile.get( entry.getKey() ).size();
			}
		}
		missingPlotsText += "\n\n"+Messages.getString("MissingPlotsListener.10") + totalPlots ; //$NON-NLS-1$ //$NON-NLS-2$

		if( missingPlots > 0 ){
			missingPlotsText += "\n"+Messages.getString("MissingPlotsListener.12") + missingPlots; //$NON-NLS-1$ //$NON-NLS-2$
		}else{
			missingPlotsText +="\n"+Messages.getString("MissingPlotsListener.14"); //$NON-NLS-1$ //$NON-NLS-2$
		}
		return missingPlotsText;
	}

	private String getTextMissingPlots(Map<String, List<String[]>> missingPlotDataPerFile) {
		StringBuilder missingPlots = new StringBuilder();

		Set<String> files = missingPlotDataPerFile.keySet();
		for (String fileToBeChecked : files) {
			missingPlots.append("\n").append(Messages.getString("MissingPlotsListener.5")).append(fileToBeChecked).append(" : \n"); //$NON-NLS-1$ //$NON-NLS-2$ //$NON-NLS-3$

			List<String[]> missingIds = missingPlotDataPerFile.get(fileToBeChecked);
			if (missingIds.isEmpty()) {
				missingPlots.append("COMPLETE "); //$NON-NLS-1$
			} else {
				StringJoiner idJoiner = new StringJoiner(",");
				for (String[] missingPlotData : missingIds) {
					idJoiner.add(missingPlotData[0]);
				}
				missingPlots.append(idJoiner.toString());
			}
			missingPlots.append("\n"); //$NON-NLS-1$
		}
		return missingPlots.toString();
	}

	private List<String[]> getPlotDataFromFile(String plotCoordinateFile) {
		final List<String[]> plotData = new ArrayList<>();
		// Closed after use : one file handle was leaked for every file the user selected. The plot loader's reader (the
		// separator and the byte order mark): with commas only, a ; file read as one cell a row and was reported COMPLETE
		try ( CSVReader plotCsvReader = CsvReaderUtils.getCsvReader(plotCoordinateFile) ) {
			String[] csvRow;
			while ((csvRow = plotCsvReader.readNext()) != null) {
				plotData.add(csvRow);
			}
		} catch (final IOException | CsvValidationException | IllegalArgumentException e) {
			// Not as a file with no plots: that was reported COMPLETE too
			throw new IllegalArgumentException(MessageFormat.format(Messages.getString("MissingPlotsListener.unreadable"), //$NON-NLS-1$
					plotCoordinateFile, e.getMessage()), e);
		}
		return plotData;
	}

	private String[] getKeys(String[] plotData ) {
		List<AttributeDefinition> keyAttributeDefinitions = earthSurveyService.getCollectSurvey().getSchema().getRootEntityDefinitions().get(0)
				.getKeyAttributeDefinitions();
		int numberOfKeys = keyAttributeDefinitions.size();
		return ArrayUtils.subarray(plotData, 0, numberOfKeys);
	}

	public Map<String, List<String[]>> getMissingPlotsByFile(Map<String, List<String[]>> plotDataByFIle, AnalysisProgress infiniteProgressMonitor) {
		final Map<String, List<String[]>> missingPlotIdsByFile = new HashMap<>();
		final Set<String> plotFiles = plotDataByFIle.keySet();
		int i = 0;
		for (final String plotFile : plotFiles) {

			infiniteProgressMonitor.updateProgress( ++i, plotFiles.size(), StringUtils.getFilename( StringUtils.cleanPath( plotFile ) ) );
			missingPlotIdsByFile.put(plotFile, new ArrayList<String[]>());

			final List<String[]> plotDataInFile = plotDataByFIle.get(plotFile);
			for (final String[] plotData : plotDataInFile) {

				String[] plotKeys = getKeys(plotData);
				// A blank or short row used to throw here and end the check of every remaining plot
				if ( plotData.length <= plotKeys.length ) {
					continue;
				}
				// If the latitude cell (second column) actually contains a number (so it is not a header row)
				// And if the plot ID is not contained in the DB. The cheap check goes first, the other one queries the database
				if (isLatitudeANumber(plotData[ plotKeys.length ]) && !isIdActivelySavedInDB(plotKeys) ) {
					missingPlotIdsByFile.get(plotFile).add(plotData);
				}
			}
		}
		return missingPlotIdsByFile;
	}

	private boolean isLatitudeANumber(String string) {
		try{
			Float.parseFloat(string);
			return true;
		}catch (Exception  e){
			return false;
		}
	}

	public Map<String, List<String[]>> getPlotDataByFile(File[] selectedPlotFiles) {
		final Map<String, List<String[]>> plotDataByFile = new HashMap<>();
		if( selectedPlotFiles != null && selectedPlotFiles.length > 0 ) {
			for (final File file : selectedPlotFiles) {
				plotDataByFile.put(file.getAbsolutePath(), getPlotDataFromFile(file.getAbsolutePath()));
			}
		}
		return plotDataByFile;
	}

	private boolean isIdActivelySavedInDB(String[] plotIds) {
		RecordFilter rf = new RecordFilter(earthSurveyService.getCollectSurvey(), EarthConstants.ROOT_ENTITY_NAME);
		rf.setKeyValues( Arrays.asList( plotIds ));
		final List<CollectRecordSummary> summaries = recordManager.loadSummaries(rf);

		if( summaries != null && summaries.size() == 1 ){
			CollectRecord record = recordManager.load(earthSurveyService.getCollectSurvey(), summaries.get(0).getId(), Step.ENTRY);
			BooleanAttribute node = null;
			try {
				node = record.findNodeByPath("/plot/"+ EarthConstants.ACTIVELY_SAVED_ATTRIBUTE_NAME); //$NON-NLS-1$
			} catch (Exception e) {
				logger.error("No actively_saved information found", e); //$NON-NLS-1$
			}
			return (node != null && !node.isEmpty() && node.getValue().getValue() );
		}else{
			return false;
		}
	}

}
