package org.openforis.collect.earth.core.handlers;

import java.util.Locale;

import org.openforis.idm.metamodel.NodeDefinition;
import org.openforis.idm.metamodel.TimeAttributeDefinition;
import org.openforis.idm.model.Time;
import org.springframework.stereotype.Component;

/**
 * @author Alfonso Sanchez-Paus Diaz
 *
 */
@Component
public class TimeAttributeHandler extends AbstractAttributeHandler<Time> {

	private static final String PREFIX = "time_";

	public TimeAttributeHandler() {
		super(PREFIX);
	}

	@Override
	public String getParameterValue(Time value) {
		// no shared SimpleDateFormat: the saves, the cloud sync and the dashboard feed format times at once
		if (value == null || value.getHour() == null || value.getMinute() == null) {
			return null;
		}
		return String.format(Locale.ROOT, "%02d:%02d", value.getHour(), value.getMinute());
	}

	@Override
	public Time createValue(String parameterValue) {
		Time time = Time.parseTime(parameterValue);
		return time;
	}

	@Override
	public boolean isParseable(NodeDefinition def) {
		return def instanceof TimeAttributeDefinition;
	}

}
