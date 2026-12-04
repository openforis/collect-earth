package org.openforis.collect.earth.app.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.io.File;
import java.io.IOException;
import java.util.Collections;

import org.junit.jupiter.api.Test;
import org.openforis.collect.io.data.DataImportState;
import org.openforis.collect.io.data.DataImportSummary;
import org.openforis.collect.io.data.XMLDataImportProcess;

/** The import of a ZIP of records: a failure that Collect's process keeps in its state is not taken for a success. */
class DataImportExportServiceTest {

	@Test
	void anImportThatFailedInsideTheProcessThrows() throws Exception {
		XMLDataImportProcess process = mock(XMLDataImportProcess.class);
		DataImportSummary summary = new DataImportSummary();
		summary.setRecordsToImport(Collections.emptyList());
		when(process.getSummary()).thenReturn(summary);
		DataImportState state = new DataImportState();
		when(process.getState()).thenReturn(state);
		when(process.call()).thenAnswer(call -> {
			state.setError(true);
			state.setErrorMessage("database is locked");
			return null;
		});

		IOException failure = assertThrows(IOException.class,
				() -> new DataImportExportService().importRecordsFrom(new File("data.zip"), process, null));
		assertEquals("database is locked", failure.getMessage());
	}
}
