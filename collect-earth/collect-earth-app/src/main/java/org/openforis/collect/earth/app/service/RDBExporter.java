package org.openforis.collect.earth.app.service;

import java.io.File;
import java.sql.Connection;
import java.sql.SQLException;

import org.openforis.collect.earth.app.EarthConstants;
import org.openforis.collect.earth.core.rdb.RelationalSchemaContext;
import org.openforis.collect.model.CollectRecord.Step;
import org.openforis.collect.relational.CollectRDBPublisher;
import org.openforis.collect.relational.CollectRdbException;
import org.openforis.collect.relational.model.RelationalSchemaConfig;
import org.openforis.idm.metamodel.Survey;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
public class RDBExporter extends RDBConnector{
	
	@Autowired
	CollectRDBPublisher collectRDBPublisher;

	@Autowired
	EarthSurveyService earthSurveyService;

	@Autowired	
	public LocalPropertiesService localPropertiesService;
		
	private final Logger logger = LoggerFactory.getLogger(RDBExporter.class);
	
	private void removeOldRdb( ) {
		if (localPropertiesService.isUsingSqliteDB()) {
			cleanSqlLiteDb();
		} else if (localPropertiesService.isUsingPostgreSqlDB()) {
			cleanPostgresDb();
		}
	}
	
	private void cleanPostgresDb( ) {
		getJdbcTemplate().execute("DROP SCHEMA IF EXISTS " + getExportTypeUsed().getRdbSchema() + " CASCADE"); //$NON-NLS-1$ //$NON-NLS-2$
		getJdbcTemplate().execute("CREATE SCHEMA IF NOT EXISTS " + getExportTypeUsed().getRdbSchema() ); //$NON-NLS-1$
	}

	public File getRdbFile( ExportType exportType) {
		return new File(exportType.getDbFileName());
	}
	
	/** Emptied, not deleted : the pool keeps connections open on the file, and on Linux and macOS they went on writing into the deleted file */
	void cleanSqlLiteDb() {
		JdbcTemplate jdbc = getJdbcTemplate();
		for (String view : jdbc.queryForList("SELECT name FROM sqlite_master WHERE type='view'", String.class)) { //$NON-NLS-1$
			jdbc.execute("DROP VIEW IF EXISTS \"" + view + "\""); //$NON-NLS-1$ //$NON-NLS-2$
		}
		for (String table : jdbc.queryForList("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'", String.class)) { //$NON-NLS-1$
			jdbc.execute("DROP TABLE IF EXISTS \"" + table + "\""); //$NON-NLS-1$ //$NON-NLS-2$
		}
		jdbc.execute("VACUUM"); //$NON-NLS-1$
	}


	public String getSchemaName( ExportType exportType ) {
		if (localPropertiesService.isUsingPostgreSqlDB()) {
			return exportType.getRdbSchema();
		} else {
			return null;
		}
	}
	
	/**
	 * @return True when the data was exported and post-processed, false when the user cancelled it or the post-processing failed.
	 *         A false means the database is half-processed : do not keep it for the next run
	 */
	public boolean exportDataToRDB(
			Survey survey, 
			ExportType exportType, 
			AnalysisProgress progressListener,
			RDBPostProcessor callbackProcessor ) throws CollectRdbException {
		
		setExportTypeUsed(exportType);
		
		// Clean the previous RDB
		removeOldRdb( );
		
		/*
		 * The SQLite DB has no limit on the length of the varchar. By default, if no
		 * RelationalSchemaConfig is passed to the export command text fields will be
		 * truncated to 255 characters
		 */
		final RelationalSchemaConfig rdbConfig = new RelationalSchemaContext().getRdbConfig();

		final String rdbPostgreSQLSchema = getSchemaName( exportType );
		
		progressListener.setMessage("Exporting collected records into Relational DB");

		try( Connection connection = getJDBCConnection() ){
			collectRDBPublisher.export( survey.getName(), 
					EarthConstants.ROOT_ENTITY_NAME,
					Step.ENTRY, 
					rdbPostgreSQLSchema,
					connection,
					rdbConfig, 
					progressListener);
			
		} catch (SQLException e1) {
			logger.error("Error with DB connection", e1);
			return false;
		}
		
		if (progressListener.isUserCancelled()) {
			return false;
		}

		try {
			setJDBCDefaultSchema( exportType);
			callbackProcessor.processRDBData(progressListener);
			return true;
		} catch (final Exception e) {
			// The caller has to know : a half-processed database used to be kept and reused by the following runs
			logger.error("Error processing quantity data", e); //$NON-NLS-1$
			return false;
		}
	}
	
	private void setJDBCDefaultSchema( ExportType exportType ) {
		if (localPropertiesService.isUsingPostgreSqlDB()) {
			getJdbcTemplate().execute("SET search_path TO " + getSchemaName( exportType )); //$NON-NLS-1$
		}
	}

}
