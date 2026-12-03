package org.openforis.collect.earth.ipcc;

import org.openforis.collect.earth.app.service.ExportType;
import org.openforis.collect.earth.app.service.RDBExporter;
import org.openforis.collect.earth.app.service.RDBPostProcessor;
import org.openforis.collect.earth.app.service.RegionCalculationUtils;
import org.openforis.collect.earth.app.service.AnalysisProgress;
import org.openforis.concurrency.Progress;
import org.openforis.idm.metamodel.Survey;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

@Component
public class IPCCRDBGenerator  {

	@Autowired
	RDBExporter rdbExporter;
	
	@Autowired
	private RegionCalculationUtils regionCalculation;
	
	public void generateRelationalDatabase(Survey modifiedSurvey, AnalysisProgress infiniteProgressMonitor) throws IPCCGeneratorException {
		RDBPostProcessor ipccCallback = postProcessIpccData();
		if (!rdbExporter.exportDataToRDB(modifiedSurvey, ExportType.IPCC, infiniteProgressMonitor, ipccCallback)) {
			// Thrown, so that the half-processed database is not zipped and reused by the next runs
			throw new IPCCGeneratorException("The IPCC database could not be generated, see the log for the cause");
		}
	}

	private RDBPostProcessor postProcessIpccData() {
		// return the implementation of a RDBPostProcessor interface (the callback when the initial RDB export is done so that we can add expansion factors )
		return (progressMonitor) -> {
			
			progressMonitor.setMessage("Calculating expansion factors");
			progressMonitor.progressMade(new Progress(0, 100));
			regionCalculation.handleRegionCalculation( ExportType.IPCC, rdbExporter.getJdbcTemplate() );
			progressMonitor.progressMade(new Progress(100, 100));		
			
		};
	}
	
	
}
