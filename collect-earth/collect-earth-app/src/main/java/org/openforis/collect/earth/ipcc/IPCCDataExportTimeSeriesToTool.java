package org.openforis.collect.earth.ipcc;

import java.util.Objects;
import java.util.Optional;
import java.util.Map;
import java.util.IdentityHashMap;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

import javax.xml.bind.JAXBContext;
import javax.xml.bind.Marshaller;

import org.apache.commons.lang3.EnumUtils;
import org.apache.commons.lang3.StringUtils;
import org.apache.commons.math3.util.Precision;
import org.openforis.collect.earth.app.service.RegionCalculationUtils;
import org.openforis.collect.earth.ipcc.controller.LandUseSubdivisionUtils;
import org.openforis.collect.earth.ipcc.model.AbstractLandUseSubdivision;
import org.openforis.collect.earth.ipcc.model.AgeClassCroplandEnum;
import org.openforis.collect.earth.ipcc.model.ClimateDomainEnum;
import org.openforis.collect.earth.ipcc.model.ClimateStratumObject;
import org.openforis.collect.earth.ipcc.model.CroplandSubdivision;
import org.openforis.collect.earth.ipcc.model.CroplandTypeEnum;
import org.openforis.collect.earth.ipcc.model.EcozoneStratumObject;
import org.openforis.collect.earth.ipcc.model.ForestSubdivision;
import org.openforis.collect.earth.ipcc.model.GrasslandSubdivision;
import org.openforis.collect.earth.ipcc.model.GrowingStockLevelEnum;
import org.openforis.collect.earth.ipcc.model.LandUseCategoryEnum;
import org.openforis.collect.earth.ipcc.model.LandUseManagementEnum;
import org.openforis.collect.earth.ipcc.model.LandUseSubdivisionStratified;
import org.openforis.collect.earth.ipcc.model.ManagementTypeEnum;
import org.openforis.collect.earth.ipcc.model.NutrientTypeEnum;
import org.openforis.collect.earth.ipcc.model.SettlementTypeEnum;
import org.openforis.collect.earth.ipcc.model.SoilStatusEnum;
import org.openforis.collect.earth.ipcc.model.SoilStratumObject;
import org.openforis.collect.earth.ipcc.model.SoilTypeEnum;
import org.openforis.collect.earth.ipcc.model.StratumObject;
import org.openforis.collect.earth.ipcc.serialize.ClimateRegion;
import org.openforis.collect.earth.ipcc.serialize.ClimateRegions;
import org.openforis.collect.earth.ipcc.serialize.CltCropland;
import org.openforis.collect.earth.ipcc.serialize.CltForestLand;
import org.openforis.collect.earth.ipcc.serialize.CltGrassland;
import org.openforis.collect.earth.ipcc.serialize.CltOtherland;
import org.openforis.collect.earth.ipcc.serialize.CltSettlement;
import org.openforis.collect.earth.ipcc.serialize.CltWetland;
import org.openforis.collect.earth.ipcc.serialize.Cropland;
import org.openforis.collect.earth.ipcc.serialize.ForestLand;
import org.openforis.collect.earth.ipcc.serialize.Grassland;
import org.openforis.collect.earth.ipcc.serialize.IPCC2006Export;
import org.openforis.collect.earth.ipcc.serialize.IPCC2006ExportSigned;
import org.openforis.collect.earth.ipcc.serialize.IpccSubdivisions;
import org.openforis.collect.earth.ipcc.serialize.LandRepresentation;
import org.openforis.collect.earth.ipcc.serialize.LandTypes;
import org.openforis.collect.earth.ipcc.serialize.LrtCountry;
import org.openforis.collect.earth.ipcc.serialize.LrtLandCategory;
import org.openforis.collect.earth.ipcc.serialize.LrtLandSubcategory;
import org.openforis.collect.earth.ipcc.serialize.LrtLandSubdivision;
import org.openforis.collect.earth.ipcc.serialize.LrtLandUnit;
import org.openforis.collect.earth.ipcc.serialize.LrtLandUnit.AreasA1D;
import org.openforis.collect.earth.ipcc.serialize.LrtLandUnitArea;
import org.openforis.collect.earth.ipcc.serialize.LrtLandUnitHistory;
import org.openforis.collect.earth.ipcc.serialize.LrtLandUnitHistoryRecord;
import org.openforis.collect.earth.ipcc.serialize.LrtLandUnits;
import org.openforis.collect.earth.ipcc.serialize.LrtRegion;
import org.openforis.collect.earth.ipcc.serialize.LrtRegions;
import org.openforis.collect.earth.ipcc.serialize.Otherland;
import org.openforis.collect.earth.ipcc.serialize.Record;
import org.openforis.collect.earth.ipcc.serialize.Settlement;
import org.openforis.collect.earth.ipcc.serialize.SocRefTable;
import org.openforis.collect.earth.ipcc.serialize.SoilType;
import org.openforis.collect.earth.ipcc.serialize.SoilTypes;
import org.openforis.collect.earth.ipcc.serialize.Tiers;
import org.openforis.collect.earth.ipcc.serialize.Wetland;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.ArgumentPreparedStatementSetter;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Component;

@Component
public class IPCCDataExportTimeSeriesToTool extends AbstractIPCCDataExport {

	private static final int AREA_PRECISION = 2;

	private static final String AREAS_SUM = "AREAS_SUM";

	private static final int DEFAULT_IPCC_TRANSITION_PERIOD = 20;

	protected static final Integer LAND_REPRESENTATION_APPROACH_USED = 2;

	private static final String XSL_VERSION = "2.861";

	private static final String SUM_EXPANSION_FACTOR = "SUM_EXPANSION_FACTOR";

	private static final String SUBDIVISION_AUX = "SUBDIV_AUX";

	private static final String PREVIOUS_GEZ = "PREVIOUS_GEZ";

	/** The area of the land units that could not be exported, logged at the end of the export */
	private double excludedArea;

	/**
	 * The value that the database holds for the region of each LrtRegion. The name of the region is cleaned up for the export
	 * ( quotes removed, "Unknown" when there is none ), so it cannot be used to find the plots of that region again
	 */
	private final Map<LrtRegion, String> regionKeyByRegion = new IdentityHashMap<>();
	
	private static final String NO_SUBDIVISION = "-1";
	
	private static final String UNKNOWN_REGION = "Unknown";
	
	@Autowired
	IPCCLandUses landUses;

	private String countryCode;

	private List<LandUseSubdivisionStratified<?>> subdivisionsStrata;

	private int startYear;

	private int endYear;

	private String stratifyByRegion;

	private int inventoryYear;

	private void addSoilTypes(LandTypes landTypes) {
		SoilTypes soilTypes = new SoilTypes();
		/*
		 * DO NOT ADD SOIL TYPES 
		 * We use the standard soil types from the GHGi tool
		 * te Enum already has the correct values in the DB
		 * */
		for (SoilStratumObject soil : getStrataSoil()) {
			SoilType soilType = new SoilType();
			soilType.setGuid(soil.getGuid());
			soilType.setId( soil.getSoilType().getId());
			soilType.setCompositionId( soil.getSoilType().getSoilCompositionId());
			soilType.setFullName(soil.getLabel());
			soilType.setRemark(soil.getDescription());
			soilTypes.getSoilType().add(soilType);
		}
		
		landTypes.setSoilTypes(soilTypes);
	}
	
	private void addClimateRegions(LandTypes landTypes) {
		ClimateRegions climateRegions = new ClimateRegions();
		for (ClimateStratumObject climate : getStrataClimate()) {
			ClimateRegion climateRegion = new ClimateRegion();
			climateRegion.setGuid(climate.getGuid());
			climateRegion.setId(climate.getClimateType().getId());
			climateRegion.setRemark(climate.getLabel());
			climateRegion.setDomainId( climate.getClimateType().getClimateDomain().getDomainId() );
			climateRegion.setRegion( climate.getClimateType().getClimateDomain().getDomainName() );
			climateRegions.getClimateRegion().add(climateRegion);
		}
		landTypes.setClimateRegions(climateRegions);
	}

	private void addForestland(LandTypes landTypes) {
		ForestLand forestLand = new ForestLand();
		List<LandUseSubdivisionStratified<?>> climateSoilLandUseCombination = getClimateSoilLandUseCombination(
				LandUseCategoryEnum.F);
		
		for (LandUseSubdivisionStratified<?> landUseSubdivisionStratified : climateSoilLandUseCombination) {
			CltForestLand cltForestLand = new CltForestLand();
			cltForestLand.setId(landUseSubdivisionStratified.getId());
			
			cltForestLand.setGuid(landUseSubdivisionStratified.getGuid());
			cltForestLand.setCountryCode(getCountryCode());
			cltForestLand.setCustomName(
					landUseSubdivisionStratified.getLandUseSubdivision().getCode() 
					+ "_" + landUseSubdivisionStratified.getClimate().getLabel() 
					+ "_" + landUseSubdivisionStratified.getSoil().getLabel()
					+ "_" + landUseSubdivisionStratified.getEcozone().getLabel()
			);
			cltForestLand.setManaged(landUseSubdivisionStratified.getLandUseSubdivision().getManagementType().equals(ManagementTypeEnum.MANAGED));
			cltForestLand.setClimateRegionId(landUseSubdivisionStratified.getClimate().getClimateType().getId());
			cltForestLand.setSoilTypeId(landUseSubdivisionStratified.getSoil().getSoilType().getId());
			cltForestLand.setSoilStatusId( SoilStatusEnum.NATURAL.getId() ); // DEFAULT TO NATURAL SOIL STATUS
			cltForestLand.setGeoPlacementId( -1 );
			// Relevant only in case of Organic soils. Should be -1 otherwise
			if( landUseSubdivisionStratified.getSoil().getSoilType().equals( SoilTypeEnum.ORG ) ) {
				cltForestLand.setNutrientTypeId( NutrientTypeEnum.UNSPECIFIED.getId() ); 
			}else {
				cltForestLand.setNutrientTypeId( NutrientTypeEnum.NOT_RELEVANT.getId() );			
			}
			cltForestLand.setEcoZoneId( landUseSubdivisionStratified.getEcozone().getEcozoneType().getId() ); // Using the "Continental" type ID from cl_continent_type in the ipcc2006.accdb
			cltForestLand.setPlantation( false );

			cltForestLand.setForestTypeId(( ( ForestSubdivision) landUseSubdivisionStratified.getLandUseSubdivision() ).getForestType().getId() );
			cltForestLand.setContinentTypeId( 1 ); // Using the "Continental" type ID from cl_continent_type in the ipcc2006.accdb
			cltForestLand.setAgeClassId( 3 ); // Using the "Unspecified" type ID from cl_age_classes in the ipcc2006.accdb

			// Set growning stock levels to < 20 years
			ClimateDomainEnum climateDomain = landUseSubdivisionStratified.getClimate().getClimateType().getClimateDomain();
			if( climateDomain.equals( ClimateDomainEnum.BOREAL ) ){
				cltForestLand.setGrowingStockLevelId( GrowingStockLevelEnum.BOREAL_21_50.getId() );				
			}else if( climateDomain.equals( ClimateDomainEnum.TEMPERATE) ){
				cltForestLand.setGrowingStockLevelId( GrowingStockLevelEnum.TEMPERATE_21_40.getId() );				
			}else if( climateDomain.equals( ClimateDomainEnum.TROPICAL) ){
				cltForestLand.setGrowingStockLevelId( GrowingStockLevelEnum.TROPICAL_21_40.getId() );				
			}else if( climateDomain.equals( ClimateDomainEnum.MEDITERRANEAN) ){
				cltForestLand.setGrowingStockLevelId( GrowingStockLevelEnum.MEDITERRANEAN__21_40.getId() );				
			}
			
			cltForestLand.setCarbonFraction(0);
			cltForestLand.setRatio(0);
			
			cltForestLand.setBcefRType(0);
			cltForestLand.setBcefR(0);
			
			cltForestLand.setAboveGroundBiomass(0);
			cltForestLand.setAboveGroundBiomassGrowth(0);
			
			cltForestLand.setMfLandUse(0);
			cltForestLand.setMfTillage(0);
			cltForestLand.setMfInput(0);
			cltForestLand.setAbandoned(false);
			
			cltForestLand.setBcefIType(0);
			cltForestLand.setBcefI(0d);
			
			cltForestLand.setBcefSType(0);
			cltForestLand.setBcefS(0d);
			
			forestLand.getCltForestLand().add(cltForestLand);
		}
		landTypes.setForestLand(forestLand);
	}

	private void addCropland(LandTypes landTypes) {
		Cropland cropLand = new Cropland();
		List<LandUseSubdivisionStratified<?>> climateSoilLandUseCombination = getClimateSoilLandUseCombination(
				LandUseCategoryEnum.C);

		for (LandUseSubdivisionStratified<?> landUseSubdivisionStratified : climateSoilLandUseCombination) {
			CltCropland cltCropLand = new CltCropland();
			cltCropLand.setId(landUseSubdivisionStratified.getId());
			cltCropLand.setGuid(landUseSubdivisionStratified.getGuid());
			cltCropLand.setCountryCode(getCountryCode());
			cltCropLand.setCustomName(landUseSubdivisionStratified.getLandUseSubdivision().getCode() + "_" + landUseSubdivisionStratified.getClimate().getLabel() + "_" + landUseSubdivisionStratified.getSoil().getLabel());
			cltCropLand.setClimateRegionId(landUseSubdivisionStratified.getClimate().getClimateType().getId());
			cltCropLand.setSoilTypeId(landUseSubdivisionStratified.getSoil().getSoilType().getId());
			cltCropLand.setSoilStatusId( SoilStatusEnum.NATURAL.getId() ); // DEFAULT TO NATURAL SOIL STATUS
			cltCropLand.setGeoPlacementId( -1 );

			// Relevant only in case of Organic soils. Should be -1 otherwise
			if( landUseSubdivisionStratified.getSoil().getSoilType().equals( SoilTypeEnum.ORG ) ) {
				cltCropLand.setNutrientTypeId( NutrientTypeEnum.UNSPECIFIED.getId() ); 
			}else {
				cltCropLand.setNutrientTypeId( NutrientTypeEnum.NOT_RELEVANT.getId() );			
			}
			
			cltCropLand.setPerennialCrops(landUseSubdivisionStratified.getLandUseSubdivision().getManagementType().equals(CroplandTypeEnum.PERENNIAL));
			
			if( landUseSubdivisionStratified.getLandUseSubdivision().getManagementType().equals(CroplandTypeEnum.PERENNIAL) ) {
				cltCropLand.setCroplandTypeId( ( (CroplandSubdivision) landUseSubdivisionStratified.getLandUseSubdivision() ).getPerennialCropType().getId() );
			}
			cltCropLand.setBWoodyUnitId( 0 );
			cltCropLand.setBHerbUnitId(0);
			cltCropLand.setAgeClassId( AgeClassCroplandEnum.UNSPECIFIED.getId());
			
			cropLand.getCltCropland().add(cltCropLand);
		}
		landTypes.setCropland(cropLand);
	}


	private void addGrassland(LandTypes landTypes) {
		Grassland grassLand = new Grassland();
		List<LandUseSubdivisionStratified<?>> climateSoilLandUseCombination = getClimateSoilLandUseCombination(
				LandUseCategoryEnum.G);

		for (LandUseSubdivisionStratified<?> landUseSubdivisionStratified : climateSoilLandUseCombination) {
			CltGrassland cltGrassLand = new CltGrassland();
			cltGrassLand.setId(landUseSubdivisionStratified.getId());
			cltGrassLand.setGuid(landUseSubdivisionStratified.getGuid());
			cltGrassLand.setCountryCode(getCountryCode());
			cltGrassLand.setCustomName(landUseSubdivisionStratified.getLandUseSubdivision().getCode() + "_" + landUseSubdivisionStratified.getClimate().getLabel() + "_" + landUseSubdivisionStratified.getSoil().getLabel());
			cltGrassLand.setManaged(landUseSubdivisionStratified.getLandUseSubdivision().getManagementType().equals(ManagementTypeEnum.MANAGED));
			cltGrassLand.setClimateRegionId(landUseSubdivisionStratified.getClimate().getClimateType().getId());
			cltGrassLand.setSoilTypeId(landUseSubdivisionStratified.getSoil().getSoilType().getId());
			cltGrassLand.setSoilStatusId( SoilStatusEnum.NATURAL.getId() ); // DEFAULT TO NATURAL SOIL STATUS
			cltGrassLand.setGeoPlacementId(-1);
			// Relevant only in case of Organic soils. Should be -1 otherwise
			if( landUseSubdivisionStratified.getSoil().getSoilType().equals( SoilTypeEnum.ORG ) ) {
				cltGrassLand.setNutrientTypeId( NutrientTypeEnum.UNSPECIFIED.getId() ); 
			}else {
				cltGrassLand.setNutrientTypeId( NutrientTypeEnum.NOT_RELEVANT.getId() );			
			}
			
			cltGrassLand.setImprovedGrassland(false);
			cltGrassLand.setVegetationTypeId( ( (GrasslandSubdivision) landUseSubdivisionStratified.getLandUseSubdivision() ).getVegetationType().getId() );
			cltGrassLand.setRatioBgbAgbHerb( ( (GrasslandSubdivision) landUseSubdivisionStratified.getLandUseSubdivision() ).getVegetationType().getRatioBgb() );
			
			cltGrassLand.setAgeClassId( AgeClassCroplandEnum.UNSPECIFIED.getId() );
			
			grassLand.getCltGrassland().add(cltGrassLand);
		}
		landTypes.setGrassland(grassLand);
	}

	private void addWetland(LandTypes landTypes) {
		Wetland wetland = new Wetland();
		List<LandUseSubdivisionStratified<?>> climateSoilLandUseCombination = getClimateSoilLandUseCombination(
				LandUseCategoryEnum.W);
		
		for (LandUseSubdivisionStratified<?> landUseSubdivisionStratified : climateSoilLandUseCombination) {
			CltWetland cltWetland = new CltWetland();
			cltWetland.setId(landUseSubdivisionStratified.getId());
			cltWetland.setGuid(landUseSubdivisionStratified.getGuid());
			cltWetland.setCountryCode(getCountryCode());
			cltWetland.setCustomName(landUseSubdivisionStratified.getLandUseSubdivision().getCode() + "_" + landUseSubdivisionStratified.getClimate().getLabel() + "_" + landUseSubdivisionStratified.getSoil().getLabel());
			cltWetland.setManaged(landUseSubdivisionStratified.getLandUseSubdivision().getManagementType().equals(ManagementTypeEnum.MANAGED));
			cltWetland.setClimateRegionId(landUseSubdivisionStratified.getClimate().getClimateType().getId());
			cltWetland.setSoilTypeId(landUseSubdivisionStratified.getSoil().getSoilType().getId());
			cltWetland.setSoilStatusId( SoilStatusEnum.NATURAL.getId() ); // DEFAULT TO NATURAL SOIL STATUS
			// Relevant only in case of Organic soils. Should be -1 otherwise
			if( landUseSubdivisionStratified.getSoil().getSoilType().equals( SoilTypeEnum.ORG ) ) {
				cltWetland.setNutrientTypeId( NutrientTypeEnum.UNSPECIFIED.getId() ); 
			}else {
				cltWetland.setNutrientTypeId( NutrientTypeEnum.NOT_RELEVANT.getId() );			
			}
			
			// 2 char value: PE = Peatland extraction; PA = Peatland abandoned, FL = Flooded land, OW = Other wetland
			cltWetland.setWetlandType( "OW"); 
			
			cltWetland.setGeoPlacementId(-1);
			
			cltWetland.setAgeClassId( AgeClassCroplandEnum.UNSPECIFIED.getId() );
						
			wetland.getCltWetland().add(cltWetland);
		}
		landTypes.setWetland(wetland);
	}
	
	private void addSettlement(LandTypes landTypes) {
		Settlement settlement = new Settlement();
		List<LandUseSubdivisionStratified<?>> climateSoilLandUseCombination = getClimateSoilLandUseCombination(
				LandUseCategoryEnum.S);
		
		for (LandUseSubdivisionStratified<?> landUseSubdivisionStratified : climateSoilLandUseCombination) {
			CltSettlement cltSettlement = new CltSettlement();
			cltSettlement.setId(landUseSubdivisionStratified.getId());
			cltSettlement.setGuid(landUseSubdivisionStratified.getGuid());
			cltSettlement.setCountryCode(getCountryCode());
			cltSettlement.setCustomName(landUseSubdivisionStratified.getLandUseSubdivision().getCode() + "_" + landUseSubdivisionStratified.getClimate().getLabel() + "_" + landUseSubdivisionStratified.getSoil().getLabel());
			cltSettlement.setClimateRegionId(landUseSubdivisionStratified.getClimate().getClimateType().getId());
			cltSettlement.setSoilTypeId(landUseSubdivisionStratified.getSoil().getSoilType().getId());
			cltSettlement.setSoilStatusId( SoilStatusEnum.NATURAL.getId() ); // DEFAULT TO NATURAL SOIL STATUS
			cltSettlement.setGeoPlacementId(-1);
			// Relevant only in case of Organic soils. Should be -1 otherwise
			if( landUseSubdivisionStratified.getSoil().getSoilType().equals( SoilTypeEnum.ORG ) ) {
				cltSettlement.setNutrientTypeId( NutrientTypeEnum.UNSPECIFIED.getId() ); 
			}else {
				cltSettlement.setNutrientTypeId( NutrientTypeEnum.NOT_RELEVANT.getId() );			
			}
			
			cltSettlement.setSettlementTypeId( ( (SettlementTypeEnum ) landUseSubdivisionStratified.getLandUseSubdivision().getManagementType() ).getId() );			
			cltSettlement.setAgeClassId( AgeClassCroplandEnum.UNSPECIFIED.getId() );
			cltSettlement.setNumberOfClasses(1);
			
			settlement.getCltSettlement().add(cltSettlement);
		}
		landTypes.setSettlement(settlement);
	}

	private void addOtherland(LandTypes landTypes) {
		Otherland otherland = new Otherland();
		List<LandUseSubdivisionStratified<?>> climateSoilLandUseCombination = getClimateSoilLandUseCombination(
				LandUseCategoryEnum.O);

		for (LandUseSubdivisionStratified<?> landUseSubdivisionStratified : climateSoilLandUseCombination) {
			CltOtherland cltOtherland = new CltOtherland();
			cltOtherland.setId(landUseSubdivisionStratified.getId());
			cltOtherland.setGuid(landUseSubdivisionStratified.getGuid());
			cltOtherland.setCountryCode(getCountryCode());
			cltOtherland.setCustomName(landUseSubdivisionStratified.getLandUseSubdivision().getCode() + "_" + landUseSubdivisionStratified.getClimate().getLabel() + "_" + landUseSubdivisionStratified.getSoil().getLabel());
			cltOtherland.setManaged(landUseSubdivisionStratified.getLandUseSubdivision().getManagementType().equals(ManagementTypeEnum.MANAGED));
			cltOtherland.setClimateRegionId(landUseSubdivisionStratified.getClimate().getClimateType().getId());
			cltOtherland.setSoilTypeId(landUseSubdivisionStratified.getSoil().getSoilType().getId());
			cltOtherland.setGeoPlacementId(-1);
			// Relevant only in case of Organic soils. Should be -1 otherwise
			if( landUseSubdivisionStratified.getSoil().getSoilType().equals( SoilTypeEnum.ORG ) ) {
				cltOtherland.setNutrientTypeId( NutrientTypeEnum.UNSPECIFIED.getId() ); 
			}else {
				cltOtherland.setNutrientTypeId( NutrientTypeEnum.NOT_RELEVANT.getId() );			
			}
			otherland.getCltOtherland().add(cltOtherland);
		}
		landTypes.setOtherland(otherland);
	}

	public File generateTimeseriesData(int inventoryYear, int startYear, int endYear, String countryCode,
			String stratifyByRegion) throws IOException, IPCCGeneratorException {
		
		this.setInventoryYear(inventoryYear);
		this.setStartYear(startYear);
		this.setEndYear(endYear);
		this.setCountryCode(countryCode);
		this.setStratifyByRegion(stratifyByRegion);
		setSubdivisionsStrata( new ArrayList<>() );
		excludedArea = 0;
		initSchemaName();

		IPCC2006Export ipcc2006Export = new IPCC2006Export();
		ipcc2006Export.setCountryCode(getCountryCode());
		ipcc2006Export.setVersion(XSL_VERSION);
		ipcc2006Export.setInventoryYear(inventoryYear);
		Tiers tiers = new Tiers();
		ipcc2006Export.setTiers( tiers);
		
		ipcc2006Export.setIpccSubdivisions( new IpccSubdivisions() );

		Record record = new Record();

		LandTypes landType = new LandTypes();
		landType.setCountryCode( countryCode );
		SocRefTable socRefTable = new SocRefTable();
		socRefTable.setCountryCode(countryCode);
		landType.setSocRefTable( socRefTable );
		
		addClimateAndSoil(landType);
		addLandClasses(landType);

		LandRepresentation landRepresentation = new LandRepresentation();
		LrtCountry lrtCountry = new LrtCountry();
		lrtCountry.setCountryCode(getCountryCode());
		lrtCountry.setArea(getTotalArea());
		lrtCountry.setRegions(getLrtRegions());
		if( excludedArea > 0 ) {
			logger.warn( "Area of the land units left out of the GHGi file, see the warnings above : " + Precision.round( excludedArea, AREA_PRECISION ) );
		}

		landRepresentation.setLrtCountry(lrtCountry);

		landType.setLandRepresentation(landRepresentation);

		record.setLandTypes(landType);

		ipcc2006Export.getRecord().add(record);

		File ipccInventroyYearTemp = generateXMLFile(ipcc2006Export);

		return ipccInventroyYearTemp;
	}

	private LrtRegions getLrtRegions() {
		LrtRegions regions = new LrtRegions();
		regionKeyByRegion.clear();

		// Collect the regions in the country
		String selectDiferentRegions = "select " + getStratifyByRegion() + ", SUM(" + RegionCalculationUtils.EXPANSION_FACTOR + ") AS " + SUM_EXPANSION_FACTOR 
		+ " from " + getSchemaName() + PLOT_TABLE 
		+ " where " + getPlotFilterClause()
		+ " GROUP BY "	+ getStratifyByRegion();
				
		Collection<LrtRegion> regionList = getJdbcTemplate().query(

				selectDiferentRegions,

				new RowMapper<LrtRegion>() {
					@Override
					public LrtRegion mapRow(ResultSet rs, int rowNum) throws SQLException {

						// What the database really holds, kept for the queries below : the name is cleaned up for the export, and
						// looking the plots up by the cleaned name found nothing for a region such as O'Brien, or for no region
						final String regionKey = rs.getString( getStratifyByRegion() );

						String regionName = regionKey;
						if( regionName == null || regionName.trim().isEmpty() ) {
                            regionName = UNKNOWN_REGION;
                        }
						regionName = regionName.replaceAll("'", ""); // remove single quotes that can cause errors when importing to IPCC
						Double area = Precision.round( rs.getDouble( SUM_EXPANSION_FACTOR ), AREA_PRECISION ) ;

						LrtRegion lrtRegion = new LrtRegion();
						lrtRegion.setArea(area);
						lrtRegion.setGuid( UUID.randomUUID().toString()  );
						lrtRegion.setName(regionName);
						lrtRegion.setApproachId( LAND_REPRESENTATION_APPROACH_USED ); // defaults to IPCC Approach 2
						regionKeyByRegion.put( lrtRegion, regionKey );

						return lrtRegion;
					}

				});

		// Add the land categories to the regions

		for (LrtRegion lrtRegion : regionList) {
			addLandCategoriesToRegion(lrtRegion);
		}

		regions.getLrtRegion().addAll(regionList);
		return regions;
	}

	private void addLandCategoriesToRegion(LrtRegion lrtRegion) {
		lrtRegion.getLandCategories(); //initialize
		for (LandUseCategoryEnum landUseCat : LandUseCategoryEnum.values()) {
			LrtLandCategory landCategory = new LrtLandCategory();
			landCategory.setLtId(landUseCat.getId());
			Collection<? extends LrtLandSubcategory> landSubcategories = getLandSubcategories(lrtRegion, landUseCat);
			if (landSubcategories.size() > 0) {
				landCategory.getLandSubcategories().getLrtLandSubcategory().addAll(landSubcategories);
				lrtRegion.getLandCategories().getLrtLandCategory().add(landCategory);
			}
		}
	}

	private Collection<? extends LrtLandSubcategory> getLandSubcategories(LrtRegion lrtRegion,
			LandUseCategoryEnum landUseCat) {

		Collection<LrtLandSubcategory> lartLandUseSubcategory = new ArrayList<LrtLandSubcategory>();
		for (LandUseManagementEnum landUseManagement : LandUseManagementEnum.find(landUseCat)) {

			LrtLandSubcategory lrtSubcategory = new LrtLandSubcategory();

			lrtSubcategory.setScatId(landUseManagement.getId());
			Collection<? extends LrtLandSubdivision> lrtLandSubdivisions = getLrtLandSubdivisions(lrtRegion,landUseManagement);
			if (lrtLandSubdivisions.size() > 0) {
				lrtSubcategory.getLandSubdivisions().getLrtLandSubdivision().addAll(lrtLandSubdivisions);
				lartLandUseSubcategory.add(lrtSubcategory);
			}

		}
		return lartLandUseSubcategory;
	}

	private Collection<? extends LrtLandSubdivision> getLrtLandSubdivisions(LrtRegion lrtRegion,
			LandUseManagementEnum landUseManagement) {

		List<LrtLandSubdivision> subdivisionsList = new ArrayList<LrtLandSubdivision>();

		for (LandUseSubdivisionStratified<?> landUseSubdivisionStratified : getSubdivisionsStrata()) {

			if (landUseSubdivisionStratified.getLandUseSubdivision().getManagementType()
					.equals(landUseManagement.getManagementType())
					&& landUseSubdivisionStratified.getLandUseCategory().equals(landUseManagement.getLuCategory())) {

				LrtLandSubdivision subdvision = new LrtLandSubdivision();
				subdvision.setCltId(landUseSubdivisionStratified.getId());
				LrtLandUnits landUnits = new LrtLandUnits();

				List<LrtLandUnit> landUnitsForStrataAndRegion = generateLandUnits(lrtRegion,
						landUseSubdivisionStratified);
				if (landUnitsForStrataAndRegion.size() > 0) {
					landUnits.getLrtLandUnit().addAll(landUnitsForStrataAndRegion);
					subdvision.setLandUnits(landUnits);
					subdivisionsList.add(subdvision);
				}
			}
		}
		return subdivisionsList;
	}

	protected RowMapper<LrtLandUnit> getLandUnitsRowMapper(LandUseSubdivisionStratified<?> landUseSubdivisionStratified) {
		return new RowMapper<LrtLandUnit>() {
			@Override
			public LrtLandUnit mapRow(ResultSet rs, int rowNum) throws SQLException {


				String subcategory = rs.getString(IPCCSurveyAdapter.TEMPLATE_LAND_USE_SUBCATEGORY);
				Integer subcategoryYearChange = getCode(rs, IPCCSurveyAdapter.TEMPLATE_LAND_USE_SUBCATEGORY_YEAR_CHANGED);
				String subdivision = rs.getString(IPCCSurveyAdapter.TEMPLATE_LAND_USE_SUBDIVISION);
				Integer subdivisionYearChange = getCode(rs, IPCCSurveyAdapter.TEMPLATE_LAND_USE_SUBDIVISION_YEAR_CHANGED);
				String initialSubdivision = rs.getString(IPCCSurveyAdapter.TEMPLATE_LAND_USE_INITIAL_SUBDIVISION);
				boolean secondLUChange = rs.getBoolean(IPCCSurveyAdapter.TEMPLATE_SECOND_LU_CHANGE);
				String secondLUConversion = rs.getString(IPCCSurveyAdapter.TEMPLATE_SECOND_LU_CONVERSION);
				Integer secondLUConversionYear = getCode(rs, IPCCSurveyAdapter.TEMPLATE_SECOND_LU_CONVERSION_YEAR);
				String secondLUSubdivision = rs.getString(IPCCSurveyAdapter.TEMPLATE_LAND_USE_SECOND_SUBDIVISION);
				Integer previousGez = getCode(rs, PREVIOUS_GEZ);
				double area = rs.getDouble(AREAS_SUM);

				String luCurrentCategory = subcategory.substring(1, 2); // The conversion would be FC (current land use would be C)
				String luPreviousCategory = subcategory.substring(0, 1); // The conversion would be FC (initial land use would be F)

				LrtLandUnit landUnit = new LrtLandUnit();

				String unitCode = subcategory +"-"+subcategoryYearChange+"-"+subdivision+"-"+subdivisionYearChange+"-";
				unitCode += initialSubdivision +"-"+subdivisionYearChange+"-";
				// Every column of the grouping, so that two land units never have the same code
				unitCode += secondLUChange + "-" + secondLUConversion + "-" + secondLUConversionYear + "-" + secondLUSubdivision + "-" + previousGez;

				landUnit.setGuid( UUID.randomUUID().toString() );
				landUnit.setUnitCode( unitCode  );
				landUnit.setTransPeriod( DEFAULT_IPCC_TRANSITION_PERIOD );
				landUnit.setIsMerged(false); // DEFAULT FALSE
				landUnit.setPmBiomass( 2 ); // DEFAULT 2
				landUnit.setPmDomDeadwood( 2 ); // DEFAULT 2
				landUnit.setPmDomLitter( 2 ); // DEFAULT 2
				landUnit.setPmSomMineral(1); // DEFAULT 1

				LrtLandUnitHistory landUnitHistory = new LrtLandUnitHistory();
				LandUseCategoryEnum luInitial = LandUseCategoryEnum.valueOf(luPreviousCategory);

				if (luCurrentCategory.equals(luPreviousCategory)) { // No change of category
					if (subdivisionYearChange != null && subdivisionYearChange > -1) { // But there is a change of subdivision within the same category

						landUnit.setConvYear(subdivisionYearChange);

						// Set the initial Land Use subdivision
						AbstractLandUseSubdivision<?> previous = LandUseSubdivisionUtils.getSubdivision(luInitial.getCode(), initialSubdivision);
						LandUseManagementEnum previousManagement = previous == null ? null
								: LandUseManagementEnum.find(luInitial, previous.getManagementType());
						if( previousManagement == null ) {
							// This used to log and then read the same null, which ended the export of every remaining land unit
							return skipLandUnit( area, "No land use subdivision for " + luInitial + " - " + initialSubdivision );
						}
						landUnit.setLtIdPrev(luInitial.getId()); // the id of the land category, as the GHGi tool reads it

						Optional<LandUseSubdivisionStratified<?>> previousStratum = findStrataLandRepresentation( luInitial, initialSubdivision, landUseSubdivisionStratified.getClimate(), landUseSubdivisionStratified.getSoil(), landUseSubdivisionStratified.getEcozone() );
						if( !previousStratum.isPresent() ) {
							return skipLandUnit( area, "No stratum for " + luInitial + " - " + initialSubdivision );
						}
						landUnit.setCltIdPrev( previousStratum.get().getId() );
					} else {
						landUnit.setConvYear(-2);
						landUnit.setLtIdPrev(-200);
						landUnit.setCltIdPrev(-200);
					}
				} else {
					landUnit.setConvYear(subcategoryYearChange == null ? -2 : subcategoryYearChange);
					landUnit.setLtIdPrev(luInitial.getId());

					Optional<LandUseSubdivisionStratified<?>> previousStratum = findStrataLandRepresentation(luInitial, initialSubdivision, landUseSubdivisionStratified.getClimate(), landUseSubdivisionStratified.getSoil(), getPreviousEcozone(luInitial, previousGez));
					if( !previousStratum.isPresent() ) {
						return skipLandUnit( area, "No stratum for " + luInitial + " - " + initialSubdivision );
					}
					landUnit.setCltIdPrev( previousStratum.get().getId() );
				}

				// The change before the previous one : second_lu_conversion starts with the oldest category ( F of FG ), the one
				// second_lu_subdivision belongs to
				if (secondLUChange && StringUtils.isNotBlank(secondLUConversion) && !NO_SUBDIVISION.equals(secondLUConversion)) {
					LandUseCategoryEnum luOldest = EnumUtils.getEnum(LandUseCategoryEnum.class, secondLUConversion.substring(0, 1));
					Optional<LandUseSubdivisionStratified<?>> oldestStratum = luOldest == null ? Optional.empty()
							: findStrataLandRepresentation(luOldest, secondLUSubdivision, landUseSubdivisionStratified.getClimate(), landUseSubdivisionStratified.getSoil(), getPreviousEcozone(luOldest, previousGez));
					if (oldestStratum.isPresent()) {
						LrtLandUnitHistoryRecord historyRecord = new LrtLandUnitHistoryRecord();
						historyRecord.setLtIdPrev(luOldest.getId());
						historyRecord.setCltIdPrev(oldestStratum.get().getId());
						historyRecord.setTransPeriod(DEFAULT_IPCC_TRANSITION_PERIOD);
						historyRecord.setConvYear(secondLUConversionYear == null ? -2 : secondLUConversionYear);
						landUnitHistory.getLrtLandUnitHistoryRecord().add(historyRecord);
					} else {
						logger.warn("No stratum for the oldest land use " + secondLUConversion + " - " + secondLUSubdivision + " , the land unit " + unitCode + " has no history");
					}
				}

				landUnit.setHistory(landUnitHistory);
				landUnit.setAreasA1D( new AreasA1D() );
				LrtLandUnit.Areas areas = new LrtLandUnit.Areas();

				for( int year=getStartYear(); year<= getEndYear(); year++ ) {
					LrtLandUnitArea lrtLandUnitArea = new LrtLandUnitArea();
					lrtLandUnitArea.setValue( Precision.round( area, AREA_PRECISION ) );
					lrtLandUnitArea.setYear( year );
					if( getInventoryYear() == year ) {
						lrtLandUnitArea.setIsSource( true );
					}
					areas.getArea().add(lrtLandUnitArea);
				}

				landUnit.setAreas(areas);
				return landUnit;
			}

			/** The mapper answers null for a land unit it cannot build : its area is counted, and logged at the end */
			private LrtLandUnit skipLandUnit(double area, String reason) {
				excludedArea += area;
				logger.warn( reason + " , the land unit is skipped" );
				return null;
			}

			private boolean isEqual(
					LandUseSubdivisionStratified<?> subdivStrata,
					LandUseCategoryEnum landUseCategory,
					String landUseSubdivision,
					ClimateStratumObject climate,
					SoilStratumObject soil,
					EcozoneStratumObject ecozone
				) {
				return
					subdivStrata.getLandUseCategory().equals(landUseCategory) &&
					subdivStrata.getLandUseSubdivision().getCode().equals( landUseSubdivision) &&
					subdivStrata.getClimate().getValue().equals(climate.getValue() )  &&
					subdivStrata.getSoil().getValue().equals(soil.getValue() ) &&
					// Only the forest strata have an ecozone, and it is not a wildcard : the first forest of any zone was taken
					( subdivStrata.getEcozone() == null ? ecozone == null
							: ecozone != null && subdivStrata.getEcozone().getValue().equals(ecozone.getValue()) );
			}

			private Optional<LandUseSubdivisionStratified<?>> findStrataLandRepresentation(
					LandUseCategoryEnum landUseCategory,
					String landUseSubdivision,
					ClimateStratumObject climate,
					SoilStratumObject soil,
					EcozoneStratumObject ecozone
				) {
				return getSubdivisionsStrata().stream()
					.filter( subdivStrata -> isEqual(subdivStrata, landUseCategory, landUseSubdivision, climate, soil, ecozone) ).findFirst();
			}
		};
	}

	/** The ecozone of the plot for a forest stratum it was in before, none for the other categories */
	private EcozoneStratumObject getPreviousEcozone(LandUseCategoryEnum category, Integer gez) {
		return category == LandUseCategoryEnum.F ? findStratum(getStrataEcozone(), gez, EcozoneStratumObject.NODATA) : null;
	}

	/** A code of the database, null for an empty one : getInt reads it as 0 */
	private static Integer getCode(ResultSet rs, String column) throws SQLException {
		int code = rs.getInt(column);
		return rs.wasNull() ? null : code;
	}

	private static <T extends StratumObject> T findStratum(List<T> strata, Integer code, T noData) {
		return strata.stream().filter(stratum -> Integer.valueOf(stratum.getValue()).equals(code)).findFirst().orElse(noData);
	}

	/**
	 * The condition on the column of a stratum, its parameters added : for the No Data stratum the plots whose code is
	 * empty or none of the known ones, as getLUSubdivisionStratifiedRowMapper put them there
	 */
	private static String getStratumCondition(String column, StratumObject stratum, StratumObject noData,
			List<? extends StratumObject> known, List<Object> queryParameters) {
		if (stratum != noData) {
			queryParameters.add(stratum.getValue());
			return column + " = ? and ";
		}
		if (known.isEmpty()) {
			return "";
		}
		known.forEach(knownStratum -> queryParameters.add(knownStratum.getValue()));
		return "( " + column + " IS NULL or " + column + " NOT IN ( " + String.join(", ", Collections.nCopies(known.size(), "?")) + " ) ) and ";
	}

	private List<LrtLandUnit> generateLandUnits(LrtRegion lrtRegion, LandUseSubdivisionStratified<?> landUseSubdivisionStratified) {

		// The value of the database for this region, null for the plots that have none
		final String regionKey = regionKeyByRegion.get( lrtRegion );

		// Generate Land Units no change FF/CC/SS/OO/WW/GG throughout the whole period

		// For each year generate the pre and post land unit

		// The ecozone of the plot when it was forest before : needed to find that forest stratum, without splitting the others
		String previousGez = "CASE WHEN " + IPCCSurveyAdapter.ATTR_PREVIOUS_CATEGORY + " = 'F' OR "
				+ IPCCSurveyAdapter.ATTR_OLDEST_CATEGORY + " = 'F' THEN " + GEZ + " END";

		String sqlGrouping = IPCCSurveyAdapter.TEMPLATE_LAND_USE_SUBCATEGORY + ", "
				+ IPCCSurveyAdapter.TEMPLATE_LAND_USE_SUBCATEGORY_YEAR_CHANGED + ", "
				+ IPCCSurveyAdapter.TEMPLATE_LAND_USE_SUBDIVISION + ", "
				+ IPCCSurveyAdapter.TEMPLATE_LAND_USE_SUBDIVISION_YEAR_CHANGED + ", "
				+ IPCCSurveyAdapter.TEMPLATE_LAND_USE_INITIAL_SUBDIVISION + ", "
				+ IPCCSurveyAdapter.TEMPLATE_LAND_USE_SECOND_SUBDIVISION + ", "
				+ IPCCSurveyAdapter.TEMPLATE_SECOND_LU_CHANGE + ", "
				+ IPCCSurveyAdapter.TEMPLATE_SECOND_LU_CONVERSION + ", "
				+ IPCCSurveyAdapter.TEMPLATE_SECOND_LU_CONVERSION_YEAR
				;

		// The parameters follow the order of the question marks below
		final List<Object> queryParameters = new ArrayList<>();
		String strataConditions =
				getStratumCondition( SOIL, landUseSubdivisionStratified.getSoil(), SoilStratumObject.NODATA, getStrataSoil(), queryParameters )
				+ getStratumCondition( CLIMATE, landUseSubdivisionStratified.getClimate(), ClimateStratumObject.NODATA, getStrataClimate(), queryParameters )
				+ ( landUseSubdivisionStratified.getEcozone() != null
					? getStratumCondition( GEZ, landUseSubdivisionStratified.getEcozone(), EcozoneStratumObject.NODATA, getStrataEcozone(), queryParameters )
					: "" );
		queryParameters.add( landUseSubdivisionStratified.getLandUseCategory().getCode() );
		queryParameters.add( landUseSubdivisionStratified.getLandUseSubdivision().getCode() );
		if( regionKey != null ) {
			queryParameters.add( regionKey );
		}

		String sqlSelectPreparedStatement =
				"select " + sqlGrouping + ", " + previousGez + " AS " + PREVIOUS_GEZ
					+ ", sum( " + RegionCalculationUtils.EXPANSION_FACTOR + ") AS " + AREAS_SUM
					+ " FROM " + getSchemaName() + PLOT_TABLE
					+ " where "
					+ strataConditions
					+ IPCCSurveyAdapter.ATTR_CURRENT_CATEGORY + " = ? and "
					+ IPCCSurveyAdapter.ATTR_CURRENT_SUBDIVISION + " = ? and "
					+ ( regionKey == null ? getStratifyByRegion() + " IS NULL " : getStratifyByRegion() + " = ? " )
					+ " and " + getPlotFilterClause()

					+ " GROUP BY " + sqlGrouping + ", " + previousGez + " ORDER BY " + AREAS_SUM
					+ " DESC";

		List<LrtLandUnit> luData = getJdbcTemplate().query(
				sqlSelectPreparedStatement,
				new ArgumentPreparedStatementSetter( queryParameters.toArray() ),
				getLandUnitsRowMapper(landUseSubdivisionStratified)

			);

		// The mapper answers null for a land unit it cannot build, and those must not reach the exported file
		luData.removeIf( Objects::isNull );
		return luData;
	}

	private Double getTotalArea() {
		return getJdbcTemplate().queryForObject(
				"select COALESCE( SUM(" + RegionCalculationUtils.EXPANSION_FACTOR + "), 0 ) from " + getSchemaName() + PLOT_TABLE
					+ " where " + getPlotFilterClause(), 
				Double.class
		);
	}

	private void addClimateAndSoil(LandTypes landTypes) {
		addClimateRegions(landTypes);
		addSoilTypes(landTypes);
	}

	private void addLandClasses(LandTypes landTypes) {
		addForestland(landTypes);
		addCropland(landTypes);
		addGrassland(landTypes);
		addSettlement(landTypes);
		addWetland(landTypes);
		addOtherland(landTypes);
	}

	protected File generateXMLFile(IPCC2006Export ipcc2006Export) throws IOException, IPCCGeneratorException {
		// Temporary files : these used to resolve against the working directory, which on a normal Windows installation is the
		// installation folder, often not writable, and two runs collided on the same name
		File xmlFileDestination = File.createTempFile("ImportIntoGHGiTool", ".xml");
		File xmlFileDestinationSigned = File.createTempFile("ImportIntoGHGiTool_with_MD5", ".xml");
		xmlFileDestination.deleteOnExit();
		xmlFileDestinationSigned.deleteOnExit();

		marshallXMLToFile(ipcc2006Export, xmlFileDestination, IPCC2006Export.class);
		/*
		try {
			// Add a signature to the ipcc2006Export so it can be ingested by the IPCC tool
			/* Until the MD5 generation is fixed we use CollectEarth as signature
			byte[] data = Files.readAllBytes(Paths.get(xmlFileDestination.toURI()));
			byte[]hash = MessageDigest.getInstance("MD5").digest(data);
			String checksum = Base64.getMimeEncoder().encodeToString(hash);
			*/
			IPCC2006ExportSigned signedIpcc2006Export = IPCC2006ExportSigned.cloneAndSign(ipcc2006Export, "CollectEarth");
			marshallXMLToFile(signedIpcc2006Export, xmlFileDestinationSigned, IPCC2006ExportSigned.class);
/*
		} catch (NoSuchAlgorithmException e) {
			throw new IPCCGeneratorException("Could not sign the GHGi Tool packages");
		}
*/
		return xmlFileDestinationSigned;
	}

	private void marshallXMLToFile(IPCC2006Export ipcc2006Export, File xmlFileDestination, Class<?> classToMarshall)
			throws IOException, IPCCGeneratorException {
		JAXBContext jc;
		try {
			//jc = JAXBContext.newInstance(ObjectFactory.class.getPackage().getName(), ObjectFactory.class.getClassLoader());
			jc = JAXBContext.newInstance(classToMarshall, classToMarshall);
			Marshaller m = jc.createMarshaller();
			m.setProperty(Marshaller.JAXB_FORMATTED_OUTPUT, Boolean.TRUE);
			try (OutputStream os = new FileOutputStream(xmlFileDestination)) {
				m.marshal(ipcc2006Export, os);
			}

		} catch (IOException e) {
			throw e;
		} catch (Exception e1) {
			// This used to be logged only, and generateXMLFile returned the file anyway : the export reported success while the
			// file it delivered was empty, or was the one left by the previous run
			throw new IPCCGeneratorException("Error marshalling data to " + xmlFileDestination.getAbsolutePath(), e1);
		}
	}

	private List<LandUseSubdivisionStratified<?>> getClimateSoilLandUseCombination(LandUseCategoryEnum luCategory) {
			ArrayList<LandUseSubdivisionStratified<?>> subdivisions = new ArrayList<LandUseSubdivisionStratified<?>>();
			String selectDistincts = null;
			// For Forest we stratify by Soil, Climate and Ecozone
			// The rest of categories only use Soil and Climate
			if( luCategory.equals( LandUseCategoryEnum.F ) ) {
				selectDistincts = "select " 
						+ "DISTINCT " + IPCCSurveyAdapter.ATTR_CURRENT_SUBDIVISION + " AS " + SUBDIVISION_AUX +", " + CLIMATE_COLUMN + ", " + SOIL_COLUMN + ", "+ GEZ_COLUMN
						+ " from " + getSchemaName() + PLOT_TABLE 
						+ " where " + IPCCSurveyAdapter.ATTR_CURRENT_CATEGORY + " = ? "
						+ " AND " + IPCCSurveyAdapter.ATTR_CURRENT_SUBDIVISION + " != ?"; // The real column : PostgreSQL does not accept the alias of the SELECT in the WHERE
			}else {
				selectDistincts = "select " 
						+ "DISTINCT " 
						+ IPCCSurveyAdapter.ATTR_CURRENT_SUBDIVISION + " AS " + SUBDIVISION_AUX +", " + CLIMATE_COLUMN + ", "	+ SOIL_COLUMN 
						+ " from " + getSchemaName() + PLOT_TABLE 
						+ " where " + IPCCSurveyAdapter.ATTR_CURRENT_CATEGORY + " = ? "
						+ " AND " + IPCCSurveyAdapter.ATTR_CURRENT_SUBDIVISION + " != ?"; // The real column : PostgreSQL does not accept the alias of the SELECT in the WHERE
			}
			
			List<LandUseSubdivisionStratified<?>> substratasInLastYear = getJdbcTemplate().query(
					selectDistincts, 
					new ArgumentPreparedStatementSetter( new Object[] {luCategory.getCode(), NO_SUBDIVISION} ),			
					getLUSubdivisionStratifiedRowMapper(luCategory, 0)
				);

			// Put these values into a variable so that we can use the same IDs later!
			subdivisions.addAll(substratasInLastYear);
			
			
			/// NOW WE GET THE PREVIOS SUBDIVISIONSSS PROBLEM IF THE FIRST YEAR HAS SUBDIVIISONS NOT PRESENT IN THE LAST
			// For Forest we stratify by Soil, Climate and Ecozone
			// The rest of categories only use Soil and Climate
			if( luCategory.equals( LandUseCategoryEnum.F ) ) {
				selectDistincts = "select " 
						+ "DISTINCT " + IPCCSurveyAdapter.TEMPLATE_LAND_USE_INITIAL_SUBDIVISION + " AS " + SUBDIVISION_AUX +", " + CLIMATE_COLUMN + ", " + SOIL_COLUMN + ", "+ GEZ_COLUMN
						+ " from " + getSchemaName() + PLOT_TABLE 
						+ " where " + IPCCSurveyAdapter.ATTR_PREVIOUS_CATEGORY + " = '" + luCategory.getCode() + "'"
						+ " AND " + IPCCSurveyAdapter.TEMPLATE_LAND_USE_INITIAL_SUBDIVISION + " != '-1'"; // The real column : PostgreSQL does not accept the alias of the SELECT in the WHERE
			}else {
				selectDistincts = "select " 
						+ "DISTINCT "  + IPCCSurveyAdapter.TEMPLATE_LAND_USE_INITIAL_SUBDIVISION + " AS " + SUBDIVISION_AUX +", " + CLIMATE_COLUMN + ", "	+ SOIL_COLUMN 
						+ " from " + getSchemaName() + PLOT_TABLE 
						+ " where " + IPCCSurveyAdapter.ATTR_PREVIOUS_CATEGORY + " = '" + luCategory.getCode() + "'" 
						+ " AND " + IPCCSurveyAdapter.TEMPLATE_LAND_USE_INITIAL_SUBDIVISION + " != '-1'"; // The real column : PostgreSQL does not accept the alias of the SELECT in the WHERE
			}
			
			List<LandUseSubdivisionStratified<?>> substratasInFirstYear = getJdbcTemplate().query(
					selectDistincts 
					,
					getLUSubdivisionStratifiedRowMapper(luCategory, subdivisions.size())
					);
	
			substratasInFirstYear.forEach( (t) -> { if( !subdivisions.contains(t) ) subdivisions.add(t); } );

			// And the subdivisions before the previous change, which the history of the land units points to
			selectDistincts = "select DISTINCT " + IPCCSurveyAdapter.TEMPLATE_LAND_USE_SECOND_SUBDIVISION + " AS " + SUBDIVISION_AUX + ", " + CLIMATE_COLUMN + ", " + SOIL_COLUMN
					+ ( luCategory.equals( LandUseCategoryEnum.F ) ? ", " + GEZ_COLUMN : "" )
					+ " from " + getSchemaName() + PLOT_TABLE
					+ " where " + IPCCSurveyAdapter.ATTR_OLDEST_CATEGORY + " = ? "
					+ " AND " + IPCCSurveyAdapter.TEMPLATE_SECOND_LU_CHANGE + " = ? "
					+ " AND " + IPCCSurveyAdapter.TEMPLATE_LAND_USE_SECOND_SUBDIVISION + " != ?";
			List<LandUseSubdivisionStratified<?>> substratasOldest = getJdbcTemplate().query(
					selectDistincts,
					new ArgumentPreparedStatementSetter( new Object[] { luCategory.getCode(), Boolean.TRUE, NO_SUBDIVISION } ),
					// Ids after every row of the two queries above, kept or not, so that none is given twice
					getLUSubdivisionStratifiedRowMapper(luCategory, substratasInLastYear.size() + substratasInFirstYear.size())
					);
			substratasOldest.forEach( (t) -> { if( !subdivisions.contains(t) ) subdivisions.add(t); } );
			
			
			subdivisionsStrata.addAll(subdivisions);
		
			return subdivisions;
	}

	private RowMapper<LandUseSubdivisionStratified<?>> getLUSubdivisionStratifiedRowMapper(
			LandUseCategoryEnum luCategory, int idStart) {
		return new RowMapper<LandUseSubdivisionStratified<?>>() {
			@Override
			public LandUseSubdivisionStratified<?> mapRow(ResultSet rs, int rowNum) throws SQLException {
				String landUseSubdivision = rs.getString( SUBDIVISION_AUX );
				// Category and code : the codes are reused between the land use categories, so looking only at the code could
				// return the subdivision of another category
				AbstractLandUseSubdivision<?> luSubItem = landUses.getLandUseSubdivisions().stream()
						.filter(luSubElem -> luSubElem.getCode().equals(landUseSubdivision)
								&& luSubElem.getCategory() == luCategory).findFirst()
						.orElseThrow(() -> new IllegalArgumentException( "No LU Subdivisions found for " + luCategory + " - " + landUseSubdivision));

				// An empty or unknown climate or soil goes to the No Data stratum, whose land units getStratumCondition finds
				ClimateStratumObject climateItem = findStratum( getStrataClimate(), getCode(rs, CLIMATE_COLUMN), ClimateStratumObject.NODATA );
				SoilStratumObject soilItem = findStratum( getStrataSoil(), getCode(rs, SOIL_COLUMN), SoilStratumObject.NODATA );
				
				Integer seqId = luCategory.getId() *1000 + getSubdivisionsStrata().size() + rowNum + idStart;
				
				// Add Ecozone to Forest subdivisions!
				if( luCategory.equals( LandUseCategoryEnum.F ) ) {
					EcozoneStratumObject ecozoneItem = findStratum( getStrataEcozone(), getCode(rs, GEZ_COLUMN), EcozoneStratumObject.NODATA );
					
					return new LandUseSubdivisionStratified<Object>(luCategory, (AbstractLandUseSubdivision<Object>) luSubItem, climateItem, soilItem, ecozoneItem, seqId);
				}else {
					return new LandUseSubdivisionStratified<Object>(luCategory, (AbstractLandUseSubdivision<Object>) luSubItem, climateItem, soilItem, seqId);
				}

			}

		};
	}

	private String getCountryCode() {
		return countryCode;
	}

	private void setCountryCode(String countryCode) {
		this.countryCode = countryCode;
	}

	private List<LandUseSubdivisionStratified<?>> getSubdivisionsStrata() {
		return subdivisionsStrata;
	}

	private int getStartYear() {
		return startYear;
	}

	private int getEndYear() {
		return endYear;
	}

	private String getStratifyByRegion() {
		return stratifyByRegion;
	}

	private void setSubdivisionsStrata(List<LandUseSubdivisionStratified<?>> subdivisionsStrata) {
		this.subdivisionsStrata = subdivisionsStrata;
	}

	private void setStartYear(int startYear) {
		this.startYear = startYear;
	}

	private void setEndYear(int endYear) {
		this.endYear = endYear;
	}

	private void setStratifyByRegion(String stratifyByRegion) {
		this.stratifyByRegion = stratifyByRegion;
	}

	private int getInventoryYear() {
		return inventoryYear;
	}

	private void setInventoryYear(int inventoryYear) {
		this.inventoryYear = inventoryYear;
	}

}
