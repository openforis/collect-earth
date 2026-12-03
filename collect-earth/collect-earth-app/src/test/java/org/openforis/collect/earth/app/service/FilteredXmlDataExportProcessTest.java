package org.openforis.collect.earth.app.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.io.File;
import java.util.Arrays;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.openforis.collect.io.data.DataExportStatus;
import org.openforis.collect.manager.RecordFileManager;
import org.openforis.collect.manager.RecordManager;
import org.openforis.collect.manager.SurveyManager;
import org.openforis.collect.model.CollectRecord;
import org.openforis.collect.model.CollectRecord.Step;
import org.openforis.collect.model.CollectRecordSummary;
import org.openforis.collect.model.CollectSurvey;
import org.openforis.collect.persistence.xml.DataMarshaller;

public class FilteredXmlDataExportProcessTest {

	@TempDir
	File folder;

	private static CollectRecordSummary summary(int id) {
		CollectRecordSummary summary = mock(CollectRecordSummary.class);
		when(summary.getId()).thenReturn(id);
		when(summary.getStep()).thenReturn(Step.ENTRY);
		return summary;
	}

	/**
	 * A record that could not be written fails the export: it is not counted as exported, and the export is no
	 * "since the last export" to count from, which would leave the record out of every later one.
	 */
	@Test
	public void aRecordThatCouldNotBeWrittenFailsTheExport() throws Exception {
		CollectSurvey survey = mock(CollectSurvey.class);
		RecordManager records = mock(RecordManager.class);
		List<CollectRecordSummary> summaries = Arrays.asList(summary(1), summary(2));
		when(records.loadSummaries(any())).thenReturn(summaries);
		when(records.load(eq(survey), eq(1), any(Step.class), anyBoolean())).thenReturn(mock(CollectRecord.class));
		when(records.load(eq(survey), eq(2), any(Step.class), anyBoolean())).thenThrow(new IllegalStateException("unreadable"));
		FilteredXmlDataExportProcess process = new FilteredXmlDataExportProcess(records, mock(RecordFileManager.class),
				mock(SurveyManager.class), mock(DataMarshaller.class));
		process.setSurvey(survey);
		process.setIncludeIdm(false);
		process.setOutputFile(new File(folder, "export.zip"));

		process.call();

		DataExportStatus status = process.getStatus();
		assertEquals(1, status.getProcessed());
		assertTrue(status.isError());
		assertFalse(status.isComplete());
		assertTrue(status.getErrorMessage().contains("1"), status.getErrorMessage());
	}
}
