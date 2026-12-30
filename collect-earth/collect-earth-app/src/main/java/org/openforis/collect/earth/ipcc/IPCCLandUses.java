package org.openforis.collect.earth.ipcc;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;

import org.openforis.collect.earth.app.service.EarthSurveyService;
import org.openforis.collect.earth.app.service.ExportType;
import org.openforis.collect.earth.app.service.RDBConnector;
import org.openforis.collect.earth.app.service.SchemaService;
import org.openforis.collect.earth.app.service.jobs.JobRefusal;
import org.openforis.collect.earth.ipcc.model.AbstractLandUseSubdivision;
import org.openforis.collect.earth.ipcc.model.CroplandSubdivision;
import org.openforis.collect.earth.ipcc.model.CroplandTypeEnum;
import org.openforis.collect.earth.ipcc.model.ForestSubdivision;
import org.openforis.collect.earth.ipcc.model.ForestTypeEnum;
import org.openforis.collect.earth.ipcc.model.GrasslandSubdivision;
import org.openforis.collect.earth.ipcc.model.LandUseCategoryEnum;
import org.openforis.collect.earth.ipcc.model.ManagementTypeEnum;
import org.openforis.collect.earth.ipcc.model.OtherlandSubdivision;
import org.openforis.collect.earth.ipcc.model.SettlementSubdivision;
import org.openforis.collect.earth.ipcc.model.SettlementTypeEnum;
import org.openforis.collect.earth.ipcc.model.VegetationTypeEnum;
import org.openforis.collect.earth.ipcc.model.WetlandSubdivision;
import org.openforis.collect.earth.core.rdb.RelationalSchemaContext;
import org.openforis.collect.relational.model.RelationalSchemaConfig;
import org.openforis.collect.relational.util.CodeListTables;
import org.openforis.idm.metamodel.CodeList;
import org.openforis.idm.metamodel.CodeListLevel;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Component;

@Component
public class IPCCLandUses extends RDBConnector {
	
	@Autowired
	private SchemaService schemaService;
	
	@Autowired
	private EarthSurveyService earthSurveyService;

	private String LU_CATEGORY_COLUMN; // Italy--> _category || Benin --> _use
	private String LU_TABLE;
	private String LU_CATEGORY_ID;
	private String schemaName;
	private String LU_SUBDIVISION ;
	private String LU_SUBDIVISION_LABEL;
	private String LU_SUBDIVISION_TABLE;
	public String CODE_LIST_LAND_USE; // ITALY -> land_uses   --  BENIN -> land_use
	public String CODE_LIST_LAND_USE_SUBCATEGORY; // Italy --> land_use_conversions  --  Benin --> land_use_subcategory
	
	Logger logger = LoggerFactory.getLogger(IPCCLandUses.class);

	private List<AbstractLandUseSubdivision> landUseSubdivisions;

	public IPCCLandUses() {
		super();
		setExportTypeUsed(ExportType.IPCC);


	}
	
	public void initializeCodeListValues() {
		// A singleton: another survey, or a refreshed database, must not get the values of the previous run
		this.landUseSubdivisions = null;
		this.CODE_LIST_LAND_USE = null;
		this.CODE_LIST_LAND_USE_SUBCATEGORY = null;
		this.LU_CATEGORY_COLUMN = null;
		this.LU_TABLE = null;

		// ITALY -> land_uses   --  BENIN -> land_use
		String[] possibleTableNames = new String[] { "land_uses", "land_use" };
		for (String tableName : possibleTableNames) {
			
			if (codeListExists(tableName)) {
				this.CODE_LIST_LAND_USE = tableName;
				break;
			}
		}
		
		if (this.CODE_LIST_LAND_USE == null) {
			throw new JobRefusal("The survey has no land use list (land_uses or land_use): the IPCC export needs one, as in the IPCC template");
		}

		// Italy --> land_use_conversions  --  Benin --> land_use_subcategory
		possibleTableNames = new String[] { "land_use_conversions", "land_use_subcategory" };
		for (String tableName : possibleTableNames) {
			
			if (codeListExists(tableName)) {
				this.CODE_LIST_LAND_USE_SUBCATEGORY = tableName;
				break;
			}
		}
		
		if (this.CODE_LIST_LAND_USE_SUBCATEGORY == null) {
			throw new JobRefusal("The survey has no list of land use conversions (land_use_conversions or land_use_subcategory): the IPCC export needs one, as in the IPCC template");
		}
		
		// The level of the land use categories: its name changed between the templates (category, use). The subdivisions
		// are the level after it, whatever its name
		CodeList landUseList = earthSurveyService.getCollectSurvey().getCodeList(CODE_LIST_LAND_USE);
		List<CodeListLevel> levels = landUseList.getHierarchy();
		int categoryLevel = -1;
		for (String name : new String[] { "category", "use" }) {
			for (int i = 0; i < levels.size() && categoryLevel < 0; i++) {
				if (levels.get(i).getName().equalsIgnoreCase(name)) {
					categoryLevel = i;
				}
			}
		}
		if (categoryLevel < 0) {
			// Without this the names of the tables and the columns were built from a null, and the queries asked for a table
			// called "null_code" and a column called "null_id"
			throw new JobRefusal("The list " + CODE_LIST_LAND_USE
					+ " has no level of land use categories (a level called use or category): the IPCC export needs one, as in the IPCC template");
		}
		if (categoryLevel + 1 >= levels.size()) {
			throw new JobRefusal("The list " + CODE_LIST_LAND_USE + " has no level of land use subdivisions after its level "
					+ levels.get(categoryLevel).getName() + ": the IPCC export needs the subdivisions of each land use category there, as in the IPCC template");
		}

		// The names of the tables and columns as Collect makes them for the levels of the list (its table name, if it has
		// one, then the level's name). They were built here as land_use_subdivision_code with a column
		// land_use_use_code_id, which a survey whose subdivisions level has another name does not have (a list of its own
		// called land_use_subdivision has that table, without the column: "no such column: land_use_use_code_id", Sentry)
		// With the configuration Collect Earth makes its database with (the id columns end in "_id", Collect's in "_id_")
		RelationalSchemaConfig config = new RelationalSchemaContext().getRdbConfig();
		LU_TABLE = CodeListTables.getTableName(config, landUseList, categoryLevel);
		LU_CATEGORY_COLUMN = CodeListTables.getCodeColumnName(config, LU_TABLE);
		// the subdivisions' link to their category: the key of the categories' table, as Collect names it in the child level
		LU_CATEGORY_ID = CodeListTables.getIdColumnName(config, LU_TABLE);
		LU_SUBDIVISION_TABLE = CodeListTables.getTableName(config, landUseList, categoryLevel + 1);
		LU_SUBDIVISION = CodeListTables.getCodeColumnName(config, LU_SUBDIVISION_TABLE);
		LU_SUBDIVISION_LABEL = CodeListTables.getLabelColumnName(config, LU_SUBDIVISION_TABLE);
	}

	/** The tables and columns the subdivisions are read from, for the tests: category table, its code and id, subdivisions table, code, label */
	String[] tableNames() {
		return new String[] { LU_TABLE, LU_CATEGORY_COLUMN, LU_CATEGORY_ID, LU_SUBDIVISION_TABLE, LU_SUBDIVISION, LU_SUBDIVISION_LABEL };
	}
	
	private boolean codeListExists(String codeListName) {
		
		try {
			return earthSurveyService.getCollectSurvey().getCodeList(codeListName) != null;
		} catch (Exception e) {
			logger.error("Error checking if code list exists " + codeListName, e);
			return false;
		}
	}

	
	public List<AbstractLandUseSubdivision> getLandUseSubdivisions() {

		if (landUseSubdivisions != null) {
			return landUseSubdivisions;
		}

		schemaName = schemaService.getSchemaPrefix(getExportTypeUsed());

		LandUseCategoryEnum[] lUseCategories = LandUseCategoryEnum.values();

		landUseSubdivisions = new ArrayList<AbstractLandUseSubdivision>();

		for (int i = 0; i < lUseCategories.length; i++) {

			landUseSubdivisions.addAll(getSubdivisions(lUseCategories[i]));

		}

		return landUseSubdivisions;

	}

	private Collection<? extends AbstractLandUseSubdivision<?>> getSubdivisions(LandUseCategoryEnum landUseCategory) {

		List<AbstractLandUseSubdivision<?>> luSubdivisions = getJdbcTemplate().query(
				"select " + LU_SUBDIVISION + "," + LU_SUBDIVISION_LABEL + " from " + schemaName + LU_SUBDIVISION_TABLE
						+ " where " + LU_CATEGORY_ID + " IN ( select " + LU_CATEGORY_ID + " from " + schemaName
						+ LU_TABLE + " where " + LU_CATEGORY_COLUMN + " = '" + landUseCategory.getCode() + "'" + ")",
				getRowMapper(landUseCategory));

		return luSubdivisions;
	}

	private RowMapper<AbstractLandUseSubdivision<?>> getRowMapper(LandUseCategoryEnum landUseCategory) {
		return new RowMapper<AbstractLandUseSubdivision<?>>() {
			@Override
			public AbstractLandUseSubdivision<?> mapRow(ResultSet rs, int rowNum) throws SQLException {

				String subdivisionCode = rs.getString(1);
				String subdivisionName = rs.getString(2);

				Integer seqId = rowNum + 1;

				switch (landUseCategory.getCode()) {
				case "F":
					return new ForestSubdivision(subdivisionCode, subdivisionName, ManagementTypeEnum.MANAGED, // Assign
																												// default
																												// management
							seqId, ForestTypeEnum.OTHER_CONIF);
				case "C":
					return new CroplandSubdivision(subdivisionCode, subdivisionName, CroplandTypeEnum.ANNUAL, // Assign
																												// default
																												// management
							seqId);
				case "G":
					return new GrasslandSubdivision(subdivisionCode, subdivisionName, ManagementTypeEnum.MANAGED, // Assign
																													// default
																													// management
							seqId, VegetationTypeEnum.SV);
				case "S":
					return new SettlementSubdivision(subdivisionCode, subdivisionName, SettlementTypeEnum.OTHER, // Assign
																													// default
																													// management
							seqId);
				case "W":
					return new WetlandSubdivision(subdivisionCode, subdivisionName, ManagementTypeEnum.UNMANAGED, // Assign
																													// default
																													// management
							seqId);
				case "O":
					return new OtherlandSubdivision(subdivisionCode, subdivisionName, ManagementTypeEnum.UNMANAGED, // Assign
																													// default
																													// management
							seqId);
				default:
					throw new IllegalArgumentException("Unknown code " + landUseCategory.getCode());
				}

			}
		};
	}

}
