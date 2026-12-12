package org.openforis.collect.earth.app.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import javax.xml.parsers.SAXParserFactory;

import org.junit.jupiter.api.Test;
import org.openforis.collect.earth.core.utils.UntrustedXml;

/**
 * With the application's libraries, Collect's record reader is Xerces (xercesImpl on the Class-Path), which resolves
 * external entities by default: the check before it reads with the same parser, and finds a DOCTYPE with it.
 */
public class UntrustedRecordXmlTest {

	@Test
	public void theCheckReadsWithTheParserCollectReadsRecordsWith() {
		assertEquals("org.apache.xerces.jaxp.SAXParserFactoryImpl", SAXParserFactory.newInstance().getClass().getName());
		assertTrue(UntrustedXml.declaresDoctype("<?xml version=\"1.0\"?><!DOCTYPE plot [<!ENTITY % d SYSTEM \"http://127.0.0.1:1/x.dtd\"> %d;]><plot/>"));
	}
}
