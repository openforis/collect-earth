package org.openforis.collect.earth.core.handlers;

import java.math.BigDecimal;
import java.math.RoundingMode;

import org.openforis.idm.metamodel.NodeDefinition;
import org.openforis.idm.metamodel.NumberAttributeDefinition;
import org.openforis.idm.metamodel.NumericAttributeDefinition.Type;
import org.openforis.idm.model.IntegerValue;
import org.springframework.stereotype.Component;

/**
 * @author Alfonso Sanchez-Paus Diaz
 *
 */
@Component
public class IntegerAttributeHandler extends AbstractAttributeHandler<IntegerValue> {

	private static final String PREFIX = "integer_";

	public IntegerAttributeHandler() {
		super(PREFIX);
	}

	@Override
	public String getParameterValue(IntegerValue value) {
		return value == null || value.getValue() == null ? null : value.getValue().toString();
	}

	@Override
	public IntegerValue createValue(String parameterValue) {
		try {
			// "12.7" is 12, as before; a number out of range is refused, where a float made 2147483648 into 2147483647
			return new IntegerValue(new BigDecimal(parameterValue.trim()).setScale(0, RoundingMode.DOWN).intValueExact(), null);
		} catch (ArithmeticException | NumberFormatException e) {
			throw new NumberFormatException( "Parameter value '" +parameterValue +"' is neither an Integer or a Real number");
		}
	}

	@Override
	public boolean isParseable(NodeDefinition def) {
		return def instanceof NumberAttributeDefinition && ((NumberAttributeDefinition) def).getType() == Type.INTEGER;
	}

}
