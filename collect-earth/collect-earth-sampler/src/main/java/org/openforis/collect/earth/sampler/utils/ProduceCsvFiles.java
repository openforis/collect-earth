package org.openforis.collect.earth.sampler.utils;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Map.Entry;
import java.util.Set;

import org.apache.commons.io.FilenameUtils;
import org.openforis.collect.earth.core.utils.CsvReaderUtils;
import org.openforis.collect.earth.sampler.processor.KmlGenerator;
import org.openforis.collect.model.CollectSurvey;
import org.openforis.idm.metamodel.AttributeDefinition;

import com.opencsv.CSVReader;
import com.opencsv.CSVWriter;
import com.opencsv.exceptions.CsvValidationException;

public class ProduceCsvFiles {

	private String[] headers;
	private String sourceCsvFile;
	private boolean randomizeLines;
	private Integer divideByColumnIndex;
	private String destinationFolder;
	private File outputFolder;
	private Integer filesToDivideInto;
	private CollectSurvey survey;
	/** The names of the files written by this run, in lower case */
	private final Set<String> namesWritten = new HashSet<>();

	public ProduceCsvFiles(CollectSurvey survey, String sourceCsvFile, String destinationFolder, boolean randomizeLines, Integer divideByColumnIndex, Integer filesToDivideInto ) {
		super();
		this.survey = survey;
		this.sourceCsvFile = sourceCsvFile;
		this.destinationFolder = destinationFolder;
		this.randomizeLines = randomizeLines;
		this.divideByColumnIndex = divideByColumnIndex;
		this.filesToDivideInto = filesToDivideInto;
	}

	private void createOutputFolder() throws IOException {
		outputFolder = new File(destinationFolder , "div_"+ filesToDivideInto);
		if( !outputFolder.isDirectory() && !outputFolder.mkdir() ){
			throw new IOException("The folder " + outputFolder + " could not be created");
		}
	}

	private int getNumberOfIDColumns(){
		if(survey!=null){
			List<AttributeDefinition> keyAttributeDefinitions = survey.getSchema().getRootEntityDefinitions().get(0).getKeyAttributeDefinitions();
			return keyAttributeDefinitions.size();
		}else{
			// Assume an standard survey with just one ID column
			return 1;
		}
	}

	/**
	 * Divides the file, answering the folder written.
	 *
	 * @throws IOException when the file cannot be read or divided, or a file cannot be written: the folder may then hold
	 *             only some of the files
	 */
	public File divideIntoFiles() throws IOException {

		File fileToDivide = new File(sourceCsvFile);
		if( !fileToDivide.exists() ){
			throw new IllegalArgumentException("The file selected " + sourceCsvFile + " does not exist");
		}

		createOutputFolder();

		// In the order of the file: which of two strata of the same file name takes a suffix does not change from run to run
		Map<String,List<String[]>> stringsPerStrata = new LinkedHashMap<>();

		try {
			processHeaders(fileToDivide);
			divideCsv(fileToDivide, stringsPerStrata, FilenameUtils.getBaseName( fileToDivide.getName() ));
		} catch (CsvValidationException e) {
			throw new IOException("The file " + sourceCsvFile + " could not be read: " + e.getMessage(), e);
		}

		return outputFolder;
	}

	private void divideCsv(File fileToDivide, Map<String, List<String[]>> stringsPerStrata, String originalFileName) throws IOException, CsvValidationException {
		try ( CSVReader reader  = CsvReaderUtils.getCsvReader(fileToDivide.getPath(), true, getHeaders() != null ) ){

			String[] csvRow;

			// First divide the lines into the files by column ( or a single file if the user chose not to divide using a column)
			while ((csvRow = reader.readNext()) != null ) {
				if( CsvReaderUtils.onlyEmptyCells( csvRow ) ){
					continue; // a blank line, most often at the end of the file
				}

				String stratumColumnValue = originalFileName;
				if( divideByColumnIndex != null ){
					if( divideByColumnIndex < 0 || divideByColumnIndex >= csvRow.length ){
						throw new IOException("A row of the file has no column " + ( divideByColumnIndex + 1 ) + " to divide it by: " + String.join(",", csvRow));
					}
					stratumColumnValue = csvRow[ divideByColumnIndex ];
				}

				stringsPerStrata.computeIfAbsent( stratumColumnValue, stratum -> new ArrayList<>() ).add( csvRow );
			}
		}

		for (Entry<String, List<String[]>> rowsByFile : stringsPerStrata.entrySet()) {
			if( randomizeLines ){
				// The rows as read, not the lines of the file: a quoted value over several lines (a KML polygon) stays whole
				Collections.shuffle( rowsByFile.getValue(), new SecureRandom() );
			}
			divideIntoFile( rowsByFile.getKey(), rowsByFile.getValue() );
		}
	}

	private void divideIntoFile(String strata, List<String[]> rows ) throws IOException {
		if( filesToDivideInto > 1 ) {

			int blockSize = rows.size() / filesToDivideInto;
			int remainder = rows.size() % filesToDivideInto;

			int fromIndex = 0;
			for( int i=1; i<=filesToDivideInto; i++) {
				// The first files take one row more each, rather than the last one the whole remainder
				int toIndex = fromIndex + blockSize + ( i <= remainder ? 1 : 0 );
				if( toIndex > fromIndex ) { // fewer rows than files: no file with the header only
					writeStringsToCsv( strata + "_" + i, rows.subList(fromIndex, toIndex) );
				}
				fromIndex = toIndex;
			}
		}else {
			writeStringsToCsv( strata, rows);
		}
	}

	private void processHeaders(File fileToDivide) throws IOException, CsvValidationException {
		try (
				CSVReader reader = CsvReaderUtils.getCsvReader(fileToDivide.getPath());
		){
			String[] firstRow = reader.readNext(); // not null: the reader refuses a file without data
			// The first column after the ID column(s) is a coordinate, with a decimal point or comma as the plot loader reads it: otherwise a header
			int coordinateColumn = getNumberOfIDColumns() + 1;
			if( coordinateColumn >= firstRow.length || !KmlGenerator.isNumber( firstRow[ coordinateColumn ] ) ){
				setHeaders( firstRow );
			}
		}
	}

	private void setHeaders(String[] csvRow) {
		headers = csvRow;
	}

	private String[] getHeaders(){
		return headers;
	}

	public void writeStringsToCsv( String fileName, List<String[]> rows) throws IOException {
		// remove characters that are not allowed in file names like ? or % but allow accents
		fileName = fileName.replaceAll("[^a-zA-Z0-9\\s\\p{L}]", "_");
		// Strata can make the same name (a/b and a?b, or Forest and forest where case is ignored): never overwrite a file of this run
		String uniqueName = fileName;
		for (int n = 2; !namesWritten.add(uniqueName.toLowerCase(Locale.ROOT)); n++) {
			uniqueName = fileName + "_" + n;
		}
		File fileOutput = new File( outputFolder, uniqueName + ".csv" );
		try(
				CSVWriter writer = new CSVWriter( new OutputStreamWriter( new FileOutputStream( fileOutput ), StandardCharsets.UTF_8 ) );
		){
			if( getHeaders() != null ){
				writer.writeNext(getHeaders());
			}

			for (String[] row : rows) {
				writer.writeNext(row);
			}
		}

	}

}
