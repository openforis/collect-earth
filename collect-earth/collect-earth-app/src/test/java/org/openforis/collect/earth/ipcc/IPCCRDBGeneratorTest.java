package org.openforis.collect.earth.ipcc;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import org.junit.jupiter.api.Test;
import org.openforis.collect.earth.app.service.AnalysisProgress;
import org.openforis.collect.earth.app.service.ExportType;
import org.openforis.collect.earth.app.service.RDBExporter;
import org.openforis.idm.metamodel.Survey;

/** A database whose expansion factors could not be computed is not kept: the next runs would reuse it. */
class IPCCRDBGeneratorTest {

	@Test
	void aFailedPostProcessingStopsTheGeneration() throws Exception {
		IPCCRDBGenerator generator = new IPCCRDBGenerator();
		generator.rdbExporter = mock(RDBExporter.class);
		when(generator.rdbExporter.exportDataToRDB(any(), eq(ExportType.IPCC), any(), any())).thenReturn(false);
		assertThrows(IPCCGeneratorException.class,
				() -> generator.generateRelationalDatabase(mock(Survey.class), mock(AnalysisProgress.class)));
	}
}
