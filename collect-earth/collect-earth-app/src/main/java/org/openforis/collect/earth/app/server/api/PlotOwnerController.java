package org.openforis.collect.earth.app.server.api;

import java.util.LinkedHashMap;
import java.util.Map;

import org.apache.commons.lang3.StringUtils;
import org.openforis.collect.earth.app.service.EarthSurveyService;
import org.openforis.collect.earth.app.service.LocalPropertiesService;
import org.openforis.collect.earth.app.service.cloud.RecordsHereByName;
import org.openforis.collect.model.CollectRecord;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Whose a plot is on this computer: the name it was last saved under, and whether that is the person collecting now.
 * On a computer several people collect on, the form asks before a change makes another person's plot theirs, as every
 * save writes the name of the person collecting into the plot, and a cloud project then sends it as theirs
 * (docs/plans/2026-12-14-several-people-one-computer.md).
 */
@RestController
public class PlotOwnerController {

	private final EarthSurveyService surveys;
	private final LocalPropertiesService properties;

	@Autowired
	public PlotOwnerController(EarthSurveyService surveys, LocalPropertiesService properties) {
		this.surveys = surveys;
		this.properties = properties;
	}

	/**
	 * {@code operator}: the name the plot was saved under ("" when it has none, or no record yet); {@code mine}: it is
	 * the person collecting now's, or nobody's
	 */
	@GetMapping("/api/plot-owner")
	public Map<String, Object> owner(@RequestParam("id") String placemarkId) {
		String operator = ""; //$NON-NLS-1$
		if (StringUtils.isNotBlank(placemarkId) && !placemarkId.contains("$[") && surveys.getCollectSurvey() != null) { //$NON-NLS-1$
			CollectRecord record = surveys.loadRecord(placemarkId.split(","), false); //$NON-NLS-1$
			if (record != null) {
				operator = RecordsHereByName.operatorOf(record);
			}
		}
		return owner(operator, properties.getOperator());
	}

	/** The answer for a plot saved under {@code operator}, with {@code now} the person collecting */
	static Map<String, Object> owner(String operator, String now) {
		String saved = StringUtils.trimToEmpty(operator);
		Map<String, Object> answer = new LinkedHashMap<>();
		answer.put("operator", saved);
		answer.put("mine", saved.isEmpty() || saved.equalsIgnoreCase(StringUtils.trimToEmpty(now)));
		return answer;
	}
}
