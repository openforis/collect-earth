package org.openforis.collect.earth.core.handlers;

import java.util.HashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.openforis.collect.earth.core.utils.CollectSurveyUtils;
import org.openforis.collect.model.NodeChangeMap;
import org.openforis.collect.model.NodeChangeSet;
import org.openforis.idm.metamodel.CodeAttributeDefinition;
import org.openforis.idm.metamodel.EntityDefinition;
import org.openforis.idm.metamodel.NodeDefinition;
import org.openforis.idm.model.Code;
import org.openforis.idm.model.CodeAttribute;
import org.openforis.idm.model.Entity;

/**
 * @author Alfonso Sanchez-Paus Diaz
 *
 */
public class EntityHandler extends AbstractAttributeHandler<Entity> {

	// the key is any code of the list ("1.5", "open forest") but one with a "]" in it
	private static final Pattern PARAMETER_NAME_PATTERN = Pattern.compile("(\\w+)(\\[([^\\]]+)\\])?\\.(\\w+)");
	
	// Expected : colllect_entity_topography[house].code_coverage=XX
	private static final String PREFIX = "entity_";

	private BalloonInputFieldsUtils balloonInputFieldUtils;
	
	public EntityHandler(BalloonInputFieldsUtils balloonInputFieldUtils) {
		super(PREFIX);
		this.balloonInputFieldUtils = balloonInputFieldUtils;
	}
	
	@Override
	public NodeChangeSet addOrUpdate(String parameterName, String parameterValue, Entity parentEntity, int childParameterIndex) {
		return addOrUpdate(parameterName, parameterValue, parentEntity, null);
	}

	/** @param invalidValues as for {@link BalloonInputFieldsUtils#saveToEntity(Map, Entity, boolean, Map)}, by the row's attribute name */
	NodeChangeSet addOrUpdate(String parameterName, String parameterValue, Entity parentEntity, Map<String, String> invalidValues) {
		NodeChangeMap result = new NodeChangeMap();
		
		// Expected parameter name:
		// collect_entity_topography[house].code_coverage=XX or collect_entity_topography[2].code_coverage=XX
		Entity childEntity = getChildEntity(parameterName, parentEntity, true);
		Map<String,String> parameters = new HashMap<String, String>();
		String childAttributeParameter = extractNestedAttributeParameterName(parameterName);
		parameters.put(childAttributeParameter, parameterValue);

		NodeChangeSet otherChangeSet = balloonInputFieldUtils.saveToEntity(parameters, childEntity, false, invalidValues);
		result.addMergeChanges(otherChangeSet);
		return result;
	}
	
	public Entity getChildEntity(String parameterName, Entity parentEntity) {
		return getChildEntity(parameterName, parentEntity, false);
	}

	public Entity getChildEntity(String parameterName, Entity parentEntity, boolean createIfMissing) {
		String cleanName = removePrefix(parameterName);
		String childEntityName = getEntityName(cleanName);
		EntityDefinition childEntityDef = (EntityDefinition) parentEntity.getDefinition().getChildDefinition(childEntityName);
		Entity childEntity;
		if (childEntityDef.isMultiple()) {
			String keyValueOrIndex = getEntityKey(cleanName);
			CodeAttributeDefinition keyCodeAttribute = childEntityDef.getEnumeratingKeyCodeAttribute();
			if (keyCodeAttribute == null) {
				int childIndex = Integer.parseInt(keyValueOrIndex) - 1;
				if (createIfMissing) {
					// every row up to the one asked for: an answer lands in its own row whatever the order of the parameters
					for (int count = parentEntity.getCount(childEntityName); count <= childIndex; count++) {
						recordUpdater.addEntity(parentEntity, childEntityName);
					}
				}
				childEntity = parentEntity.getChild(childEntityName, childIndex);
			} else {
				childEntity = CollectSurveyUtils.getChildEntity(parentEntity, childEntityName, keyValueOrIndex);
				if (childEntity == null) {
					// A record without the row of that item: saved before the item was added to the list (Sentry: "cambios[1]",
					// 130 reports from projects with their own form). Read, the row is empty; saved, it is added as Collect
					// adds the enumerated rows of a new record, the item's code as its key
					if (!CollectSurveyUtils.getEnumeratingCodes(keyCodeAttribute).contains(keyValueOrIndex)) {
						throw new IllegalStateException(String.format("Enumerated entity expected but not found: %s[%s]", childEntityName, keyValueOrIndex));
					}
					childEntity = createIfMissing ? addEnumeratedRow(parentEntity, childEntityDef, keyCodeAttribute, keyValueOrIndex) : null;
				}
			}
		} else {
			childEntity = (Entity) parentEntity.getChild(childEntityDef);
		}
		return childEntity;
	}
	
	
	/** A row of an enumerated entity added for the item of that code, its key set to the code */
	private Entity addEnumeratedRow(Entity parentEntity, EntityDefinition rowDef, CodeAttributeDefinition keyDef, String code) {
		recordUpdater.addEntity(parentEntity, rowDef);
		Entity row = (Entity) parentEntity.getChild(rowDef, parentEntity.getCount(rowDef) - 1);
		CodeAttribute key = (CodeAttribute) row.getChild(keyDef);
		if (key == null) {
			recordUpdater.addAttribute(row, keyDef.getName(), new Code(code));
		} else {
			recordUpdater.updateAttribute(key, new Code(code));
		}
		return row;
	}

	@Override
	public String getParameterValue(Entity value) {
		throw new UnsupportedOperationException("Cannot create a value for a Entity object");
	}

	@Override
	protected Entity createValue(String parameterValue) {
		throw new UnsupportedOperationException("Cannot create enumerated entities, they should be automatically initialized by RecordManager");
	}

	public String extractNestedAttributeParameterName(String parameterName) {
		return extractParameterPart(parameterName, 4);
	}

	private String getEntityKey(String parameterName) {
		return extractParameterPart(parameterName, 3);
	}

	// topography[house].code_coverage=XX
	private String getEntityName(String parameterName) {
		return extractParameterPart(parameterName, 1);
	}

	private String extractParameterPart(String parameterName, int index) {
		Matcher matcher = PARAMETER_NAME_PATTERN.matcher(parameterName);
		if (matcher.matches()) {
			String part = matcher.group(index);
			return part;
		} else {
			throw new IllegalArgumentException("Unexpected parameter format: " + parameterName);
		}
	}
	
	@Override
	public boolean isParseable(NodeDefinition def) {
		return def instanceof EntityDefinition;
	}

	@Override
	public boolean isMultiValueAware() {
		return true;
	}
}
