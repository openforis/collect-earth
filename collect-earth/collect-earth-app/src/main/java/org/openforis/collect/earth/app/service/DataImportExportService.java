package org.openforis.collect.earth.app.service;

import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;

import org.apache.commons.lang3.StringUtils;
import org.openforis.collect.earth.app.EarthConstants;
import org.openforis.collect.earth.app.service.LocalPropertiesService.EarthProperty;
import org.openforis.collect.earth.app.view.Messages;
import org.openforis.collect.earth.core.utils.UntrustedXml;
import org.openforis.collect.io.data.CSVDataExportProcess;
import org.openforis.collect.io.data.CSVDataImportProcess;
import org.openforis.collect.io.data.DataExportStatus;
import org.openforis.collect.io.data.DataImportState;
import org.openforis.collect.io.data.DataImportSummaryItem;
import org.openforis.collect.io.data.XMLDataExportProcess;
import org.openforis.collect.io.data.XMLDataImportProcess;
import org.openforis.collect.io.data.csv.CSVDataExportParameters;
import org.openforis.collect.io.data.csv.CSVDataImportSettings;
import org.openforis.collect.manager.RecordFileManager;
import org.openforis.collect.manager.RecordManager;
import org.openforis.collect.manager.SurveyManager;
import org.openforis.collect.manager.process.AbstractProcess;
import org.openforis.collect.model.CollectRecord;
import org.openforis.collect.model.CollectRecord.Step;
import org.openforis.collect.model.RecordFilter;
import org.openforis.collect.persistence.xml.DataMarshaller;
import org.openforis.commons.collection.Predicate;
import org.openforis.idm.model.BooleanAttribute;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationContext;
import org.springframework.stereotype.Component;

/**
 * @author Alfonso Sanchez-Paus Diaz
 *
 */
@Component
public class DataImportExportService {

	@Autowired
	private EarthSurveyService earthSurveyService;

	@Autowired
	private LocalPropertiesService localPropertiesService;
	
	@Autowired
	private KmlGeneratorService kmlGeneratorService;

	/*
	 * Injected the same way ( and with the same names ) as Collect's own XMLDataExportProcess does,
	 * so that they are resolved to the same beans. They are used by FilteredXmlDataExportProcess,
	 * which is created by hand and therefore gets no injection of its own.
	 */
	@Autowired
	private RecordManager recordManager;

	@Autowired
	private RecordFileManager recordFileManager;

	@Autowired
	private SurveyManager surveyManager;

	@Autowired
	private DataMarshaller dataMarshaller;

	private final Logger logger = LoggerFactory.getLogger(DataImportExportService.class);
	/**
	 * Use the application context to get a new bean everytime the data is exported ( as a new instance is needed every time)
	 */
	@Autowired
	private ApplicationContext applicationContext;

	private void addRecordsToImportList( List<DataImportSummaryItem> recordsToImport, List<Integer> entryIdsToImport) {
		if (recordsToImport != null) {
			List<DataImportSummaryItem> cleanRecordsToImport = recordsToImport;
			for (final DataImportSummaryItem importRecord : cleanRecordsToImport) {
				entryIdsToImport.add(importRecord.getEntryId());
			}
		}
	}
	
	public CSVDataExportProcess exportSurveyAsCsv(File exportToFile, boolean includeCodeItemLabelColumn) {
		final CSVDataExportProcess csvDataExportProcess = applicationContext.getBean(CSVDataExportProcess.class);
		csvDataExportProcess.setOutputFile(exportToFile);

		csvDataExportProcess.setEntityId(earthSurveyService.getRootEntityDefinition().getId());
		csvDataExportProcess.setRecordFilter( getRecordFilter() ) ;

		CSVDataExportParameters config = new CSVDataExportParameters();
		config.setIncludeAllAncestorAttributes(true);
		config.setIncludeEnumeratedEntities(true);
		config.setIncludeMultipleEntities(true);
		config.setLanguageCode( localPropertiesService.getValue(EarthProperty.UI_LANGUAGE) );
		config.setIncludeCodeItemLabelColumn(includeCodeItemLabelColumn);
		csvDataExportProcess.setConfiguration(config);

		return csvDataExportProcess;
	}

	private RecordFilter getRecordFilter( ) {
		RecordFilter recordFilter = new RecordFilter(earthSurveyService.getCollectSurvey(), earthSurveyService.getRootEntityDefinition().getId());
		recordFilter.setStepGreaterOrEqual(Step.ENTRY);
		return recordFilter;
	}

	public XMLDataExportProcess exportSurveyAsZipWithXml(File exportToFile, Date modifiedSince) throws Exception {
		final XMLDataExportProcess xmlDataExportProcess = applicationContext.getBean(XMLDataExportProcess.class);
		xmlDataExportProcess.setOutputFile(exportToFile);
		xmlDataExportProcess.setRootEntityName(EarthConstants.ROOT_ENTITY_NAME);
		xmlDataExportProcess.setSurvey(earthSurveyService.getCollectSurvey());
		xmlDataExportProcess.setModifiedSince(modifiedSince);
		xmlDataExportProcess.setIncludeIdm(true);
		xmlDataExportProcess.setSteps(new Step[] { Step.ENTRY });

		return xmlDataExportProcess;
	}

	/**
	 * Exports the records of the survey to a ZIP file containing the data as XML, keeping only the
	 * records that have the given values for the key or the summary attributes of the plot.
	 *
	 * Both lists are positional : the values match the order of the key ( or summary ) attributes of
	 * the root entity, the blank ones match any value and a value containing * is used as a wildcard.
	 * When no value is given at all the export falls back to Collect's own export process, so that
	 * the unfiltered exports keep behaving exactly as before.
	 *
	 * @param exportToFile the file to export the data to
	 * @param modifiedSince if not null, only the records modified after this date are exported
	 * @param keyValues the values that the key attributes of the exported records must have
	 * @param summaryValues the values that the summary attributes of the exported records must have
	 */
	public AbstractProcess<Void, DataExportStatus> exportSurveyAsZipWithXml(File exportToFile, Date modifiedSince,
			List<String> keyValues, List<String> summaryValues) throws Exception {

		if (isEmpty(keyValues) && isEmpty(summaryValues)) {
			return exportSurveyAsZipWithXml(exportToFile, modifiedSince);
		}

		RecordFilter recordFilter = new RecordFilter(earthSurveyService.getCollectSurvey(),
				earthSurveyService.getRootEntityDefinition().getId());
		recordFilter.setModifiedSince(modifiedSince);
		if (!isEmpty(keyValues)) {
			recordFilter.setKeyValues(keyValues);
		}
		if (!isEmpty(summaryValues)) {
			recordFilter.setSummaryValues(summaryValues);
		}

		final FilteredXmlDataExportProcess exportProcess = new FilteredXmlDataExportProcess(recordManager,
				recordFileManager, surveyManager, dataMarshaller);
		exportProcess.setOutputFile(exportToFile);
		exportProcess.setSurvey(earthSurveyService.getCollectSurvey());
		exportProcess.setIncludeIdm(true);
		exportProcess.setSteps(new Step[] { Step.ENTRY });
		exportProcess.setRecordFilter(recordFilter);

		return exportProcess;
	}

	private boolean isEmpty(List<String> values) {
		if (values == null || values.isEmpty()) {
			return true;
		}
		for (String value : values) {
			if (value != null && value.trim().length() > 0) {
				return false;
			}
		}
		return true;
	}


	public CSVDataImportProcess getCsvImporterProcess(File importFromFile) {
		final CSVDataImportProcess importProcess = applicationContext.getBean("transactionalCsvDataImportProcess", CSVDataImportProcess.class);

		importProcess.setFile(importFromFile);
		importProcess.setSurvey(earthSurveyService.getCollectSurvey());
		importProcess.setParentEntityDefinitionId(earthSurveyService.getRootEntityDefinition().getId());
		importProcess.setStep(Step.ENTRY );
		CSVDataImportSettings settings = new CSVDataImportSettings();
		settings.setRecordValidationEnabled(false);
		settings.setInsertNewRecords(false);
		settings.setNewRecordVersionName(null);
		settings.setReportNoRecordFoundErrors(false);
		importProcess.setSettings(settings);
		return importProcess;
	}

	public XMLDataImportProcess getImportSummary(File zipWithXml, boolean importNonFinishedPlots) throws Exception {
		// A data export from someone else: Collect's reader of its records resolves what a DOCTYPE declares (fetching any
		// address, reading files of this computer), so a record that declares one is not read, nor the file
		String unsafe = UntrustedXml.entryDeclaringDoctype(zipWithXml);
		if (unsafe != null) {
			logger.warn("Import refused: {} of {} declares a DOCTYPE", unsafe, zipWithXml.getName()); //$NON-NLS-1$
			throw new IOException(String.format(Messages.getString("DataPage.import.doctype"), unsafe)); //$NON-NLS-1$
		}
		final XMLDataImportProcess dataImportProcess = applicationContext.getBean(XMLDataImportProcess.class);
		dataImportProcess.init();
		dataImportProcess.setFile(zipWithXml);
		dataImportProcess.setValidateRecords(false);
		dataImportProcess.prepareToStartSummaryCreation();

		if( !importNonFinishedPlots ){ // Import only plots whose actively_saved state is set to true
			dataImportProcess.setIncludeRecordPredicate( new Predicate<CollectRecord>() {

				@Override
				public boolean evaluate(CollectRecord record) {
					boolean include = true;

					try {
						final BooleanAttribute node = (BooleanAttribute) record.getNodeByPath("/plot/" + EarthConstants.ACTIVELY_SAVED_ATTRIBUTE_NAME); //$NON-NLS-1$

						include = (node == null || (node != null && !node.isEmpty() && node.getValue().getValue()) );
					} catch (Exception e) {
						logger.error("No \"/plot/actively_saved\" node found ", e ); //$NON-NLS-1$
					}

					return include;
				}
			});
		}
		return dataImportProcess;
	}

	public void importRecordsFrom(File zipWithXml, XMLDataImportProcess dataImportProcess, List<DataImportSummaryItem> listConflictingRecords) throws Exception {
		final List<Integer> entryIdsToImport = new ArrayList<Integer>();

		addRecordsToImportList( listConflictingRecords, entryIdsToImport);
		addRecordsToImportList( dataImportProcess.getSummary().getRecordsToImport(),entryIdsToImport);

		dataImportProcess.setEntryIdsToImport(entryIdsToImport);
		dataImportProcess.prepareToStartImport();
		dataImportProcess.call();
		// The process keeps its failure in its state rather than throwing it
		DataImportState ended = dataImportProcess.getState();
		if (ended != null && ended.isError()) {
			throw new IOException(StringUtils.defaultIfBlank(ended.getErrorMessage(), Messages.getString("DataPage.processFailed"))); //$NON-NLS-1$
		}

		// Imported records keep the time they were saved elsewhere: the plots map asks for every status again
		earthSurveyService.recordsChangedElsewhere();

		int conflictingRecordsAdded = 0;
		if (listConflictingRecords != null) {
			conflictingRecordsAdded = listConflictingRecords.size();
		}

		logger.warn("Data imported into db. Number of Records imported : {} Conflicting records added : {}" //$NON-NLS-1$ //$NON-NLS-2$
				,entryIdsToImport.size(), conflictingRecordsAdded);
	}

	public AbstractProcess<Void, DataExportStatus> exportSurveyAsBackup(File exportToFile) {
		final CSVDataExportProcess csvDataExportProcess = applicationContext.getBean(CSVDataExportProcess.class);
		csvDataExportProcess.setOutputFile(exportToFile);
		csvDataExportProcess.setEntityId(earthSurveyService.getRootEntityDefinition().getId());
		csvDataExportProcess.setRecordFilter( getRecordFilter() ) ;


		CSVDataExportParameters config = new CSVDataExportParameters();
		config.setIncludeAllAncestorAttributes(true);
		config.setIncludeCodeItemPositionColumn(true);
		config.setIncludeKMLColumnForCoordinates(true);
		csvDataExportProcess.setConfiguration(config);
		return csvDataExportProcess;
	}

	public EarthSurveyService getEarthSurveyService() {
		return earthSurveyService;
	}

}
