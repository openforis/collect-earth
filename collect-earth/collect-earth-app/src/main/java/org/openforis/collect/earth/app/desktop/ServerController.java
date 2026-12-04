package org.openforis.collect.earth.app.desktop;

import java.io.File;
import java.io.IOException;
import java.net.BindException;
import java.sql.Connection;
import java.text.MessageFormat;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;
import java.beans.PropertyChangeListener;
import java.beans.PropertyChangeSupport;
import java.util.Map;

import javax.swing.JOptionPane;

import org.apache.commons.text.StringEscapeUtils;
import org.eclipse.jetty.server.Connector;
import org.eclipse.jetty.server.Server;
import org.eclipse.jetty.server.ServerConnector;
import org.eclipse.jetty.util.thread.ExecutorThreadPool;
import org.eclipse.jetty.webapp.WebAppContext;
import org.openforis.collect.earth.app.EarthConstants;
import org.openforis.collect.earth.app.EarthConstants.CollectDBDriver;
import org.openforis.collect.earth.app.service.AbstractEarthSurveyService;
import org.openforis.collect.earth.app.service.BrowserService;
import org.openforis.collect.earth.app.service.FolderFinder;
import org.openforis.collect.earth.app.service.LocalPropertiesService;
import org.openforis.collect.earth.app.service.LocalPropertiesService.EarthProperty;
import org.openforis.collect.earth.app.service.cloud.CloudSyncService;
import org.openforis.collect.earth.app.view.Messages;
import org.openforis.collect.earth.sampler.utils.FreemarkerTemplateUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.BeanCreationException;
import org.springframework.web.context.WebApplicationContext;
import org.springframework.web.context.support.WebApplicationContextUtils;

import freemarker.template.TemplateException;

/**
 * Controls the Jetty server, starting and stopping it as well as reporting its staus.
 *
 * @author Alfonso Sanchez-Paus Diaz
 *
 */
public class ServerController {

	private static final String EARTH_SUBDOMAIN = "earth"; //$NON-NLS-1$
	public static final String SERVER_EVENT_PROPERTY = "serverEvent"; //$NON-NLS-1$
	private final PropertyChangeSupport propertyChangeSupport = new PropertyChangeSupport(this);


	public static final String IPCC_RDB_SUFFIX = "Ipcc"; //$NON-NLS-1$
	
	// Make sure that the default ports are the same for Server and Generator
	private static final String DEFAULT_PORT = "80"; //$NON-NLS-1$

	public enum ServerInitializationEvent{
		SERVER_STOPPED_EVENT("The Server has stopped"),
		SERVER_STARTED_EVENT("The server started without problems"),
		SERVER_STARTED_NO_DB_CONNECTION_EVENT("Collect Earth could not start due to a DB connection issue"),
		SERVER_STARTED_WITH_DATABASE_CHANGE_EVENT( "Collect Earth started but the PostgreSQL DB could not be reached (SQLite used instead until problems are fixed)"),
		SERVER_FAILED_TO_RESTART_EVENT("Collect Earth could not restart its internal server after a configuration or project change");

		private String message;

		private ServerInitializationEvent(String message) {
			this.message = message;
		}

		@Override
		public String toString() {
			return message;
		}

	}

	private Server server;
	private final Logger logger = LoggerFactory.getLogger(ServerController.class);
	private WebAppContext root;
	static LocalPropertiesService localPropertiesService;

	public WebApplicationContext getContext() {
		WebApplicationContext webApplicationContext = null;
		try {
			webApplicationContext = WebApplicationContextUtils.getRequiredWebApplicationContext(getRoot().getServletContext());
		} catch (Exception e) {
			logger.error("Error getting web application context", e); //$NON-NLS-1$
		}
		return webApplicationContext;
	}

	private static String getDbURL(final CollectDBDriver collectDBDriver) {
		// jdbc:postgresql://hostname:port/dbname

		String url = collectDBDriver.getUrl();
		url = url.replace("REPLACE_HOSTNAME", localPropertiesService.getValue(EarthProperty.DB_HOST)); //$NON-NLS-1$
		url = url.replace("REPLACE_PORT", localPropertiesService.getValue(EarthProperty.DB_PORT)); //$NON-NLS-1$
		url = url.replace("REPLACE_DBNAME", localPropertiesService.getValue(EarthProperty.DB_NAME)); //$NON-NLS-1$
		return url;
	}

	static boolean isPortInUse(Throwable failure) {
		for (Throwable t = failure; t != null; t = t.getCause()) {
			if (t instanceof BindException) {
				return true;
			}
		}
		return false;
	}

	private void showPortInUseMessage(IOException e) {
		try {
			EarthApp.closeSplash();
			// The port as text : MessageFormat would print the number 8028 as "8,028"
			JOptionPane.showMessageDialog(null,
					MessageFormat.format(Messages.getString("EarthApp.75"), String.valueOf(getPort()), e.getMessage()), //$NON-NLS-1$
					"Collect Earth", JOptionPane.WARNING_MESSAGE); //$NON-NLS-1$
		} catch (Exception noScreen) {
			logger.debug("The port-in-use message could not be shown", noScreen); //$NON-NLS-1$
		}
	}

	private int getPort() {
		return Integer.parseInt(listeningPort(localPropertiesService));
	}

	/** The port this computer's server listens on; in CLIENT_MODE getPort() is the remote server's */
	static String listeningPort(LocalPropertiesService properties) {
		String webPort = properties.getLocalPort();
		if (webPort == null || webPort.isEmpty()) {
			webPort = DEFAULT_PORT;
		}
		return webPort;
	}

	private WebAppContext getRoot() {
		return root;
	}

	private void setRoot(WebAppContext root) {
		this.root = root;
	}

	private boolean initilizeDataSources() throws IOException, TemplateException {

		CollectDBDriver collectDBDriver = localPropertiesService.getCollectDBDriver();
		boolean isConnectionTypeSwitched = false;
		// Before the check below: a fallback of the previous start must not skip the reachability test
		LocalPropertiesService.setPostgreSqlFallback(false);
		if(localPropertiesService.isUsingPostgreSqlDB() && !isPostgreSQLReachable(collectDBDriver) ){

			logger.warn("Impossible to reach the PostgreSQL server at " + getDbURL(CollectDBDriver.POSTGRESQL));
			logger.warn("Using the SQLite version until fixed!");
			logger.error("Impossible to reach the PostgreSQL server at " + getDbURL(CollectDBDriver.POSTGRESQL) + " using SQLite version");
			collectDBDriver = CollectDBDriver.SQLITE;
			isConnectionTypeSwitched = true;
			LocalPropertiesService.setPostgreSqlFallback(true);
		}

		final File jettyAppCtxTemplateSrc = new File("resources/applicationContext.fmt"); //$NON-NLS-1$
		final File jettyAppCtxDst = new File(EarthConstants.GENERATED_FOLDER + "/applicationContext.xml"); //$NON-NLS-1$

		final Map<String, String> data = new java.util.HashMap<>();

		data.put("driver", collectDBDriver.getDriverClass()); //$NON-NLS-1$
		data.put("url", getDbURL(collectDBDriver)); //$NON-NLS-1$
		data.put("urlIpcc", getIpccDbURL(collectDBDriver)); //$NON-NLS-1$
		data.put("username", localPropertiesService.getValue(EarthProperty.DB_USERNAME)); //$NON-NLS-1$
		data.put("password", localPropertiesService.getValue(EarthProperty.DB_PASSWORD)); //$NON-NLS-1$
		// SQLite is a single-writer file database, so it must keep a single pooled connection.
		// PostgreSQL (typically remote) benefits from several connections so requests and the
		// background write-behind flusher do not serialize on a single connection.
		// CLOUD mode uses the same local SQLite file (plus background sync), so it is also single-writer.
		boolean singleWriter = collectDBDriver == CollectDBDriver.SQLITE || collectDBDriver == CollectDBDriver.CLOUD;
		data.put("maxTotal", singleWriter ? "1" : "10"); //$NON-NLS-1$ //$NON-NLS-2$ //$NON-NLS-3$
		data.put("collectEarthExecutionFolder", System.getProperty("user.dir") + File.separator); //$NON-NLS-1$ //$NON-NLS-2$

		writeApplicationContext(jettyAppCtxTemplateSrc, jettyAppCtxDst, data);


		return isConnectionTypeSwitched;

	}

	/** The context with the values of data, written private to its owner as it holds the database password. */
	static void writeApplicationContext(File template, File destination, Map<String, String> data) throws IOException, TemplateException {
		destination.getParentFile().mkdirs();
		destination.createNewFile();
		LocalPropertiesService.ownerOnly(destination.toPath());
		// Attribute values: a folder like C:\Users\Romeo&Giulietta or a password with & or " made the XML invalid
		data.replaceAll((key, value) -> StringEscapeUtils.escapeXml10(value));
		FreemarkerTemplateUtils.applyTemplate(template, destination, data);
	}

	private boolean isPostgreSQLReachable(CollectDBDriver collectDBDriver) {
		boolean connectionWorked = false;
		try ( Connection connection = DriverManager.getConnection(
				getDbURL(collectDBDriver),
				localPropertiesService.getValue(EarthProperty.DB_USERNAME),
				localPropertiesService.getValue(EarthProperty.DB_PASSWORD)
				) ){
			String query="select version()";
			try( Statement s = connection.createStatement() ){
				try( ResultSet rs=s.executeQuery(query) ){
					while(rs.next())
					{
						logger.debug( "It works, there are " + rs.getString(1) + " rows on the ofc_record table");
					}
					connectionWorked = true;
				}
			}
			ensureCollectSchema(connection);
		}
		catch(Exception e){
			logger.error("Error while testing the connection to the postgresSQL DB", e);
		}

		return connectionWorked;

	}

	/** The schema Collect's tables go in (its liquibase changelogs name it, and do not create it) */
	static final String COLLECT_SCHEMA = "collect"; //$NON-NLS-1$

	/**
	 * Makes the schema Collect needs when the database has none: an office's new, empty PostgreSQL stopped Collect Earth
	 * from starting, with nothing said ("schema collect does not exist" in the log only;
	 * docs/plans/2026-11-15-workflow-review.md). A user who may not create it gets its reason in the log, and the start
	 * goes on as before.
	 */
	static void ensureCollectSchema(Connection connection) {
		try (Statement s = connection.createStatement()) {
			s.execute("CREATE SCHEMA IF NOT EXISTS " + COLLECT_SCHEMA); //$NON-NLS-1$
		} catch (Exception e) {
			LoggerFactory.getLogger(ServerController.class).error(
					"The schema \"" + COLLECT_SCHEMA + "\" could not be made in the PostgreSQL database: ask its administrator to run CREATE SCHEMA " //$NON-NLS-1$ //$NON-NLS-2$
							+ COLLECT_SCHEMA + " (with rights for this user), or give this user the right to make it", e); //$NON-NLS-1$
		}
	}

	public static String getIpccDbURL(CollectDBDriver collectDBDriver) {
		String urlIpccDB = getDbURL(collectDBDriver);

		if (collectDBDriver == CollectDBDriver.SQLITE || collectDBDriver == CollectDBDriver.CLOUD) {
			urlIpccDB += IPCC_RDB_SUFFIX;
		}
		return urlIpccDB;
	}
	
	public void startServer(PropertyChangeListener listener) throws Exception {

		localPropertiesService = new LocalPropertiesService();

		if (listener != null) {
			this.addPropertyChangeListener(listener);
		}

		StartupProgressWindow.step(Messages.getString("StartupWindow.database")); //$NON-NLS-1$
		boolean postgresConnectionSwitchedtoSqlite = initilizeDataSources();
		try {

			final String webappDirLocation = FolderFinder.getCollectEarthDataFolder();

			// The port that we should run on can be set into an environment variable
			// Look for that variable and default to 8080 if it isn't there.

			// For log4j 1.2 --> Moving to Log4J2
			//PropertyConfigurator.configure(this.getClass().getResource("/WEB-INF/conf/log4j.properties"));

			//server = new Server(new ExecutorThreadPool(10, 50, 5, TimeUnit.SECONDS)); // For JEtty 7
			//server = new Server(new ExecutorThreadPool(50, 50, 5, TimeUnit.MILLISECONDS) ); // For JEtty 9, different parameters for the constructor
			server = new Server(new ExecutorThreadPool() ); // For JEtty 9.4, different parameters for the constructor

			// Jetty 9 declared setStopTimeout on AbstractLifeCycle, so it could be set on the
			// connector. Jetty 10 keeps it only on the Server, where it bounds the graceful stop
			// of the connectors as well.
			server.setStopTimeout(1000);

			// // Use blocking-IO connector to improve throughput
			// HTTP/1.1 only, as Jetty's default connector is: keep it so. Jetty 10's HTTP/2 and HTTP/3 accept a request whose
			// Host and :authority differ (CVE-2026-6790, fixed in Jetty 12 only), and OwnPagesOnlyFilter decides by the Host
			// header; on HTTP/1.1 Jetty refuses that mismatch itself.
			final ServerConnector connector = new ServerConnector(server);
			connector.setName( LocalPropertiesService.LOCAL_HOST + ":" + getPort()); //$NON-NLS-1$
			// Listen only to this computer unless the server_bind_address property says otherwise : the endpoints published here have no
			// authentication, so on 0.0.0.0 anybody in the network can save records, load project files and restart the application.
			// Set server_bind_address=0.0.0.0 in earth.properties to serve the instances that run in CLIENT_MODE
			final String bindAddress = localPropertiesService.getServerBindAddress();
			if( !LocalPropertiesService.LOCAL_HOST.equals( bindAddress ) ){
				logger.warn("The Collect Earth server listens on {} : its endpoints are not authenticated and can be reached from other computers", bindAddress); //$NON-NLS-1$
			}
			connector.setHost( bindAddress );

			connector.setPort(getPort());

			server.setConnectors(new Connector[] { connector });

			WebAppContext wweAppContext = new WebAppContext();
			setRoot(wweAppContext);

			getRoot().setContextPath("/" + EARTH_SUBDOMAIN); //$NON-NLS-1$

			getRoot().setDescriptor(this.getClass().getResource("/WEB-INF/web.xml").toURI().toString()); //$NON-NLS-1$

			getRoot().setResourceBase(webappDirLocation);

			// Parent loader priority is a class loader setting that Jetty accepts.
			// By default Jetty will behave like most web containers in that it will
			// allow your application to replace non-server libraries that are part of the container.
			// Setting parent loader priority to true changes this behaviour.
			// Read more here:
			// http://wiki.eclipse.org/Jetty/Reference/Jetty_Classloading
			getRoot().setParentLoaderPriority(true);

			server.setHandler(getRoot());
			server.setStopAtShutdown(true);
			StartupProgressWindow.step(Messages.getString("StartupWindow.project")); //$NON-NLS-1$
			server.start();

			Object attribute = getRoot().getServletContext().getAttribute(WebApplicationContext.ROOT_WEB_APPLICATION_CONTEXT_ATTRIBUTE);

			// When the Spring web context is re-created on a restart (e.g. after changing the project or
			// properties), CGLIB cannot redefine its proxy classes in the same classloader and the context
			// fails to start with a LinkageError. Jetty only logs this as a WARN and keeps the HTTP connector
			// running, which would otherwise leave Collect Earth as an orphan headless process with no window.
			// This is not recoverable in-process, so shut down in a controlled manner instead of limping along.
			if (isContextReloadFailure(attribute)) {
				logger.error("The Collect Earth server context could not be re-created after a configuration/project change. Shutting down to avoid leaving an orphan process.", (Throwable) attribute); //$NON-NLS-1$
				stopServerQuietly();
				fireServerEvent(ServerInitializationEvent.SERVER_FAILED_TO_RESTART_EVENT);
				return;
			}

			if (attribute instanceof BeanCreationException) {
				( (BeanCreationException) attribute).printStackTrace(System.out);
				logger.error("Error creating the database connection", attribute); //$NON-NLS-1$
				fireServerEvent(ServerInitializationEvent.SERVER_STARTED_NO_DB_CONNECTION_EVENT);
			} else {
				if (postgresConnectionSwitchedtoSqlite){
					fireServerEvent(ServerInitializationEvent.SERVER_STARTED_WITH_DATABASE_CHANGE_EVENT);
				}else{
					fireServerEvent(ServerInitializationEvent.SERVER_STARTED_EVENT);
				}
			}

			// Force the local properties to be loaded before the browserservice is instantiated!! DO NOT REMOVE
			if( getContext() != null ) {
				getContext().getBean(LocalPropertiesService.class);
				// BrowserService now uses Spring lifecycle events (ApplicationListener<ContextClosedEvent>)
				// instead of Observer pattern, so no need to register it here
				getContext().getBean(BrowserService.class);
			}

		} catch (final IOException e) {
			if (isPortInUse(e)) {
				// Something took the port after EarthApp found it free : a second Collect Earth started at the same moment,
				// or one that is still closing. This used to exit at once with "Error initializing local properties" in the
				// log and nothing on screen, so Collect Earth simply vanished (JAVA-COLLECT-EARTH-557)
				logger.warn("Port {} is already in use, Collect Earth cannot start : {}", getPort(), e.getMessage()); //$NON-NLS-1$
				showPortInUseMessage(e);
			} else {
				logger.error("Error starting the server", e); //$NON-NLS-1$
			}
			System.exit(1);
		} catch (Exception e) {
			logger.error("Error staring the server", e); //$NON-NLS-1$
			System.exit(1);
			
		}


	}

	public void stopServer() throws Exception {
		if (server != null && server.isRunning()) {
			flushPendingRecords();
			server.stop();
			fireServerEvent(ServerInitializationEvent.SERVER_STOPPED_EVENT);
		}
	}

	/**
	 * Persist any balloon changes that are still buffered in memory (write-behind) before
	 * the server and its database connection pool are shut down, so no data entered by the
	 * user is lost when Collect Earth closes or restarts.
	 */
	private void flushPendingRecords() {
		try {
			if (getContext() != null) {
				getContext().getBean(AbstractEarthSurveyService.class).flushAll();
			}
		} catch (Exception e) {
			logger.error("Error flushing pending records before stopping the server", e); //$NON-NLS-1$
		}
		flushCloudSync();
	}

	/**
	 * Best-effort final push of any records still queued for the cloud project before the
	 * database connection pool is torn down. Runs after {@link AbstractEarthSurveyService#flushAll()}
	 * so that records just written to SQLite are already enqueued. Bounded so shutdown is not delayed
	 * when the network is unavailable; unsent records simply remain queued for the next launch.
	 */
	private void flushCloudSync() {
		try {
			if (getContext() != null) {
				getContext().getBean(CloudSyncService.class).shutdownAndFlush(10000);
			}
		} catch (Exception e) {
			logger.error("Error flushing pending cloud sync records before stopping the server", e); //$NON-NLS-1$
		}
	}

	/**
	 * Detects whether the web application context failed to start because its Spring proxy classes could not
	 * be regenerated when the context was reloaded. This happens on a restart because CGLIB cannot define a
	 * proxy class with the same name twice in the same classloader, surfacing as a {@link LinkageError} in the
	 * cause chain. Such a failure is not recoverable in-process, so Collect Earth must shut down cleanly.
	 */
	private boolean isContextReloadFailure(Object contextAttribute) {
		if (!(contextAttribute instanceof Throwable)) {
			return false;
		}
		Throwable cause = (Throwable) contextAttribute;
		while (cause != null) {
			if (cause instanceof LinkageError) {
				return true;
			}
			cause = cause.getCause();
		}
		return false;
	}

	/**
	 * Stops the embedded server without firing a {@link ServerInitializationEvent#SERVER_STOPPED_EVENT}, used
	 * during a controlled shutdown so the HTTP port is released and no orphan process remains.
	 */
	private void stopServerQuietly() {
		try {
			if (server != null && server.isRunning()) {
				flushPendingRecords();
				server.stop();
			}
		} catch (Exception e) {
			logger.error("Error stopping the server during controlled shutdown", e); //$NON-NLS-1$
		}
	}

	/**
	 * Fires a property change event to all registered listeners.
	 */
	private void fireServerEvent(ServerInitializationEvent event) {
		propertyChangeSupport.firePropertyChange(SERVER_EVENT_PROPERTY, null, event);
	}

	/**
	 * Adds a property change listener.
	 */
	public void addPropertyChangeListener(PropertyChangeListener listener) {
		propertyChangeSupport.addPropertyChangeListener(listener);
	}

	/**
	 * Removes a property change listener.
	 */
	public void removePropertyChangeListener(PropertyChangeListener listener) {
		propertyChangeSupport.removePropertyChangeListener(listener);
	}

	/**
	 * Removes all property change listeners.
	 */
	public void removeAllPropertyChangeListeners() {
		for (PropertyChangeListener listener : propertyChangeSupport.getPropertyChangeListeners()) {
			propertyChangeSupport.removePropertyChangeListener(listener);
		}
	}


	public static String getHostAddress(String host, String port) {
		String hostAndPort = ""; //$NON-NLS-1$
		if (host != null && host.length() > 0) {
			hostAndPort = host;
			if (port != null && port.length() > 0) {
				hostAndPort += ":" + port; //$NON-NLS-1$
			}

			hostAndPort = "http://" + hostAndPort + "/" + EARTH_SUBDOMAIN + "/"; //$NON-NLS-1$ //$NON-NLS-2$ //$NON-NLS-3$
		}
		return hostAndPort;

	}
}
