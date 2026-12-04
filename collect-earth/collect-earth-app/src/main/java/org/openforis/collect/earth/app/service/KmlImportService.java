package org.openforis.collect.earth.app.service;

import java.io.BufferedInputStream;
import java.io.BufferedWriter;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

import javax.xml.parsers.DocumentBuilder;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.parsers.ParserConfigurationException;

import org.apache.commons.lang3.StringUtils;
import org.openforis.collect.io.metadata.collectearth.CollectEarthGridTemplateGenerator;
import org.openforis.collect.io.metadata.collectearth.CollectEarthProjectFileCreator;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.w3c.dom.Document;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;
import org.xml.sax.SAXException;

@Component
public class KmlImportService {

	Map<String,Integer> namesAndTimes = new HashMap<>();

	@Autowired
	LocalPropertiesService localPropertiesService;

	@Autowired
	EarthProjectsService earthProjectsService;

	@Autowired
	EarthSurveyService earthSurveyService;


	/*
	 *
	 <Placemark>
			<name>one</name>
			<LookAt>
				<longitude>-5.89991123135449</longitude>
				<latitude>41.60459478540565</latitude>
				<altitude>0</altitude>
				<heading>-1.425202537313517e-006</heading>
				<tilt>0</tilt>
				<range>177418.783783632</range>
				<gx:altitudeMode>relativeToSeaFloor</gx:altitudeMode>
			</LookAt>
			<styleUrl>#m_ylw-pushpin</styleUrl>
			<Point>
				<gx:drawOrder>1</gx:drawOrder>
				<coordinates>-5.899911231354489,41.60459478540565,0</coordinates>
			</Point>
		</Placemark>
	 *
	 *
	 */

	private File createTempCsv( File kmlFile) throws ParserConfigurationException, SAXException, IOException{
		final DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
		factory.setNamespaceAware(true); // a KML may prefix its elements (k:Placemark): matched by their local names
		// The KML comes from somebody else. A KML never needs a DOCTYPE, and refusing it blocks the external entities (XXE)
		// that would let the file read other local files, like earth.properties with the database password.
		// ( This feature is understood both by the JDK parser and by Xerces, unlike the ACCESS_EXTERNAL_DTD attribute )
		factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true); //$NON-NLS-1$
		factory.setXIncludeAware(false);
		factory.setExpandEntityReferences(false);
		final DocumentBuilder builder = factory.newDocumentBuilder();
		// Parsing the File ( not a Reader ) lets the parser honour the encoding declared in the KML, and a byte-order mark
		final Document doc = builder.parse(kmlFile);

        NodeList placemarks = doc.getElementsByTagNameNS("*", "Placemark"); //$NON-NLS-1$ //$NON-NLS-2$

        File tempFile = File.createTempFile("kmlExtractedPointsTemplate", ".csv");
        tempFile.deleteOnExit();

        // Write directly to file instead of building large StringBuilder in memory
        try (BufferedWriter bw = new BufferedWriter(new OutputStreamWriter(new FileOutputStream(tempFile), StandardCharsets.UTF_8))) {
            // Write header
            bw.write(CollectEarthProjectFileCreator.PLACEHOLDER_ID_COLUMNS_HEADER);
            bw.write(",YCoordinate,XCoordinate"); //$NON-NLS-1$
            bw.write(CollectEarthProjectFileCreator.PLACEHOLDER_FOR_EXTRA_COLUMNS_HEADER);
            bw.write("\r\n"); //$NON-NLS-1$

            for (int i = 0; i < placemarks.getLength(); i++) {
                Node placemark = placemarks.item(i);

                if (placemark.hasChildNodes()) {
                    NodeList childNodes = placemark.getChildNodes();
                    String longitude = ""; //$NON-NLS-1$
                    String latitude = ""; //$NON-NLS-1$
                    for (int j = 0; j < childNodes.getLength(); j++) {

                        Node placemarkChild = childNodes.item(j);

                        // The constant first: a text node has no local name
                        if ("Point".equalsIgnoreCase(placemarkChild.getLocalName())) { //$NON-NLS-1$
                            String coordinates = processPoint(placemarkChild);

                            // A point with no coordinates, or with a single value, used to end the import of the whole file
                            String[] splitCoords = coordinates == null ? new String[0] : coordinates.split(","); //$NON-NLS-1$
                            if (splitCoords.length > 1) {
                                longitude = splitCoords[0];
                                latitude = splitCoords[1];
                            }

                        } else if ("Multigeometry".equalsIgnoreCase(placemarkChild.getLocalName())) { //$NON-NLS-1$ // Special case for QGis generated KML

                            NodeList childMultigemoetryNodes = placemarkChild.getChildNodes();

                            for (int t = 0; t < childMultigemoetryNodes.getLength(); t++) {

                                Node multigeometryChild = childMultigemoetryNodes.item(t);
                                if ("Point".equals(multigeometryChild.getLocalName())) { //$NON-NLS-1$
                                    String coordinates = processPoint(multigeometryChild);

                                    String[] splitCoords = coordinates == null ? new String[0] : coordinates.split(","); //$NON-NLS-1$

                                    if (splitCoords.length > 1) {
                                        longitude = splitCoords[0];
                                        latitude = splitCoords[1];
                                    }
                                }
                            }
                        }
                    }
                    if (latitude.isEmpty()) {
                        continue; // a polygon or a line: no plot, rather than a row without coordinates
                    }
                    // Write row directly to file
                    bw.write(CollectEarthProjectFileCreator.PLACEHOLDER_ID_COLUMNS_VALUES);
                    bw.write("_"); //$NON-NLS-1$
                    bw.write(String.valueOf(i + 1));
                    bw.write(","); //$NON-NLS-1$
                    bw.write(latitude);
                    bw.write(","); //$NON-NLS-1$
                    bw.write(longitude);
                    bw.write(CollectEarthProjectFileCreator.PLACEHOLDER_FOR_EXTRA_COLUMNS_VALUES);
                    bw.write("\r\n"); //$NON-NLS-1$
                }
            }
        }

		try (BufferedInputStream bis = new BufferedInputStream( new FileInputStream(tempFile) )) {
			CollectEarthGridTemplateGenerator generator = new CollectEarthGridTemplateGenerator();
			return generator.generateTemplateCSVFile(earthSurveyService.getCollectSurvey(), bis);
		}
	}

	/**
	 * @return The "longitude,latitude[,elevation]" text of the point, or null when the KML has no usable coordinates for it
	 */
	public String processPoint(Node placemarkChild) {
		NodeList lookAtNodes  = placemarkChild.getChildNodes();
		String coordinates = null;
		for (int h=0; h<lookAtNodes.getLength(); h++){
			Node lookAtChild = lookAtNodes.item(h);
			if( "coordinates".equalsIgnoreCase(lookAtChild.getLocalName()) ){ //$NON-NLS-1$
				// An empty <coordinates/> element has no child, which used to throw here
				Node coordinatesText = lookAtChild.getFirstChild();
				if( coordinatesText != null ){
					// A KML written with indentation puts newlines and spaces around the coordinates, and they ended up inside the CSV
					coordinates = StringUtils.trimToNull( coordinatesText.getNodeValue() );
				}
			}
		}
		return coordinates;
	}

	/**
	 * The placemarks of the KML as a plots CSV, in a temporary file: what the Swing entry wrote before asking where to
	 * save it, for the pages (ToolsService.loadKml).
	 */
	public File extractPointsToCsv(File kmlFile) throws ParserConfigurationException, SAXException, IOException {
		return createTempCsv(kmlFile);
	}

}
