package org.openforis.collect.earth.core.utils;

import java.io.IOException;
import java.io.InputStream;
import java.io.Reader;
import java.io.StringReader;
import java.util.Enumeration;
import java.util.Locale;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

import javax.xml.parsers.ParserConfigurationException;
import javax.xml.parsers.SAXParserFactory;

import org.xml.sax.Attributes;
import org.xml.sax.InputSource;
import org.xml.sax.SAXException;
import org.xml.sax.XMLReader;
import org.xml.sax.ext.DefaultHandler2;

/**
 * Whether XML from someone else (a record of a data export, a cloud record being corrected) declares a DOCTYPE, before
 * Collect reads it. Collect's record reader (DataUnmarshaller, the data import) resolves the entities a DOCTYPE declares,
 * external ones included: a record could make Collect Earth fetch any address (sending the Windows password hash to a
 * share, or a file's line to a server) or put a file of the computer in an answer. No record Collect writes has one.
 * <p>
 * The XML is read with a parser of the same kind as Collect's (JAXP's SAX, Xerces), which reads its encoding the same
 * way, so a DOCTYPE cannot hide from this in UTF-16 or behind a byte order mark. It stops at the DOCTYPE, before its
 * subset or anything it names is loaded, and at the first element otherwise: a record is not read whole.
 */
public final class UntrustedXml {

	/** The reading stopped where it found what it looked for */
	private static final class Stop extends SAXException {
		private static final long serialVersionUID = 1L;
		final boolean doctype;

		Stop(boolean doctype) {
			super(doctype ? "DOCTYPE" : "element");
			this.doctype = doctype;
		}
	}

	private UntrustedXml() {
	}

	/** The XML of a record, as a text */
	public static boolean declaresDoctype(String xml) {
		return xml != null && declaresDoctype(new InputSource(new StringReader(xml)));
	}

	/** The XML of a record, as bytes in their own encoding */
	public static boolean declaresDoctype(InputStream xml) {
		return declaresDoctype(new InputSource(xml));
	}

	/** The XML of a record, as characters */
	public static boolean declaresDoctype(Reader xml) {
		return declaresDoctype(new InputSource(xml));
	}

	/** The name of the first .xml entry of the ZIP that declares a DOCTYPE, or null when none does */
	public static String entryDeclaringDoctype(java.io.File zip) throws IOException {
		try (ZipFile file = new ZipFile(zip)) {
			Enumeration<? extends ZipEntry> entries = file.entries();
			while (entries.hasMoreElements()) {
				ZipEntry entry = entries.nextElement();
				if (entry.isDirectory() || !entry.getName().toLowerCase(Locale.ROOT).endsWith(".xml")) { //$NON-NLS-1$
					continue;
				}
				try (InputStream in = file.getInputStream(entry)) {
					if (declaresDoctype(in)) {
						return entry.getName();
					}
				}
			}
		}
		return null;
	}

	private static boolean declaresDoctype(InputSource source) {
		try {
			XMLReader reader = parser();
			DefaultHandler2 handler = new DefaultHandler2() {
				@Override
				public void startDTD(String name, String publicId, String systemId) throws SAXException {
					throw new Stop(true);
				}

				@Override
				public void startElement(String uri, String localName, String qName, Attributes attributes) throws SAXException {
					throw new Stop(false);
				}
			};
			reader.setContentHandler(handler);
			reader.setProperty("http://xml.org/sax/properties/lexical-handler", handler); //$NON-NLS-1$
			// Nothing is ever fetched, whatever the XML names
			reader.setEntityResolver((publicId, systemId) -> new InputSource(new StringReader(""))); //$NON-NLS-1$
			reader.parse(source);
			return false;
		} catch (Stop stop) {
			return stop.doctype;
		} catch (SAXException | IOException e) {
			// Not well-formed before its first element: Collect cannot read it as a record either, and says so
			return false;
		} catch (ParserConfigurationException e) {
			throw new IllegalStateException("No XML parser", e); //$NON-NLS-1$
		}
	}

	private static XMLReader parser() throws ParserConfigurationException, SAXException {
		SAXParserFactory factory = SAXParserFactory.newInstance();
		factory.setNamespaceAware(true);
		for (String feature : new String[] { "http://xml.org/sax/features/external-general-entities", //$NON-NLS-1$
				"http://xml.org/sax/features/external-parameter-entities", //$NON-NLS-1$
				"http://apache.org/xml/features/nonvalidating/load-external-dtd" }) { //$NON-NLS-1$
			try {
				factory.setFeature(feature, false);
			} catch (ParserConfigurationException | SAXException e) {
				// a parser without it: the DOCTYPE stops the reading before anything is loaded all the same
			}
		}
		return factory.newSAXParser().getXMLReader();
	}
}
