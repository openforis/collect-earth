package org.openforis.collect.earth.app.desktop;

import java.awt.Desktop;
import java.awt.SplashScreen;
import java.awt.Taskbar;
import java.awt.desktop.AppReopenedListener;
import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.text.MessageFormat;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import java.net.HttpURLConnection;
import java.net.Socket;
import java.net.URL;
import java.net.URLConnection;
import java.net.URLEncoder;
import java.beans.PropertyChangeListener;
import java.nio.charset.StandardCharsets;

import javax.swing.ImageIcon;
import javax.swing.JDialog;
import javax.swing.JOptionPane;
import javax.swing.SwingUtilities;
import javax.swing.UIManager;

import org.apache.commons.lang3.StringUtils;
import org.apache.commons.text.StringEscapeUtils;
import org.apache.commons.lang3.SystemUtils;
import org.openforis.collect.earth.app.CollectEarthUtils;
import org.openforis.collect.earth.app.desktop.ServerController.ServerInitializationEvent;
import org.openforis.collect.earth.app.logging.GAlogger;
import org.openforis.collect.earth.app.server.LoadProjectFileServlet;
import org.openforis.collect.earth.app.server.OpenWindowServlet;
import org.openforis.collect.earth.app.service.SafetyCopy;
import org.openforis.collect.earth.app.service.BackupSqlLiteService;
import org.openforis.collect.earth.app.service.BrowserService;
import org.openforis.collect.earth.app.service.EarthProjectsService;
import org.openforis.collect.earth.app.service.FolderFinder;
import org.openforis.collect.earth.app.service.KmlGeneratorService;
import org.openforis.collect.earth.app.service.LocalPropertiesService;
import org.openforis.collect.earth.app.service.QuitService;
import org.openforis.collect.earth.app.service.SecretProtector;
import org.openforis.collect.earth.app.service.ShellFolderFallback;
import org.openforis.collect.earth.app.service.UpdateIniUtils;
import org.openforis.collect.earth.app.service.cloud.AssignedPlotFileSetup;
import org.openforis.collect.earth.app.service.cloud.MyPlotsService;
import org.openforis.collect.earth.app.service.cloud.TrainingPlotFiles;
import org.openforis.collect.earth.app.service.notices.Notice;
import org.openforis.collect.earth.app.service.notices.NoticeService;
import org.openforis.collect.earth.app.service.WindowLayoutService;
import org.openforis.collect.earth.app.view.Messages;
import org.openforis.collect.earth.sampler.utils.KmlGenerationException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.BeanCreationNotAllowedException;
import org.springframework.web.context.WebApplicationContext;


import org.openforis.collect.earth.app.ErrorReports;
import org.openforis.collect.earth.app.logging.DiskFull;
import org.openforis.collect.earth.app.service.LostCharacters;
import io.sentry.Sentry;
import io.sentry.protocol.User;

/**
 * Contains the main class that starts Collect Earth and opens Google Earth.
 *
 * @author Alfonso Sanchez-Paus Diaz
 *
 */
public class EarthApp {

	private static final String COLLECT_EARTH_USER_FOLDER_PROPERTY = "collectEarth.userFolder"; //$NON-NLS-1$
	/** What the process that replaces this one writes before it has a log of its own */
	private static final String RELAUNCH_LOG_FILE = "relaunch.log"; //$NON-NLS-1$
	/** A new process that the JVM refuses is gone well within this; a new Collect Earth is still starting */
	private static final int RELAUNCH_GRACE_SECONDS = 5;

	static {
		// This has to happen before the logger below is created, so it cannot wait until main() runs : loading this class already
		// initialises that field, log4j configures itself the first time a logger is used, and log4j2.xml interpolates this
		// property to place earth_error.log. Setting it in main() was too late, the appender received a path with a literal
		// ${sys:collectEarth.userFolder} in it and the error log was never written.
		// The property is used by web.xml as well
		if (System.getProperty(COLLECT_EARTH_USER_FOLDER_PROPERTY) == null) {
			System.setProperty(COLLECT_EARTH_USER_FOLDER_PROPERTY, FolderFinder.getCollectEarthDataFolder());
		}
	}

	private static Logger logger = LoggerFactory.getLogger(EarthApp.class);
	private static ServerController serverController;
	private static EarthApp earthApp;

	static void closeSplash() {
		try {
			final SplashScreen splash = SplashScreen.getSplashScreen();
			if (splash != null) {
				splash.close();
			}
		} catch (final IllegalStateException e) {
			logger.error("Error closing the splash window", e); //$NON-NLS-1$
		}
	}

	/**
	 * Start the application, opening Google Earth and starting the Jetty server.
	 *
	 * @param args No arguments are used by this method.
	 */
	public static void main(String[] args) {

		try {
			// The name of the menu bar and the Dock on macOS, not "java"; read when AWT starts, so before anything of Swing
			if (SystemUtils.IS_OS_MAC) {
				System.setProperty("apple.awt.application.name", "Collect Earth"); //$NON-NLS-1$ //$NON-NLS-2$
			}

			// collectEarth.userFolder is set in the static block above, before the first logger of this class is created

			// Before anything loads JNA (the protection of the cloud token below, the window icons)
			JnaDispatchLibrary.useCopyIn(new File(FolderFinder.getCollectEarthDataFolder()));

			// The system's look for the Swing that is left (the file chooser of the pages, the messages shown when there is
			// no page): a native-looking file dialog on Windows and macOS
			try {
				UIManager.setLookAndFeel(UIManager.getSystemLookAndFeelClassName());
			} catch (Exception ex) {
				System.err.println("Failed to initialize LaF");
			}

			// Specify a browser as http.agent so that calls to CloudFlare hosted
			// OpenForis.org do not return with a 403 http error
			System.setProperty("http.agent",
					"Mozilla/5.0 (Macintosh; U; Intel Mac OS X 10.4; en-US; rv:1.9.2.2) Gecko/20100316 Firefox/3.6.2");

			initializeSentry();
			// Once, before the settings are first read (which changes them) and the database opened (Collect brings it up
			// to date): a copy of Collect Earth 1's database and settings as they were, which no backup rotation deletes
			SafetyCopy.beforeFirstStart();
			SafetyCopy.rememberFirstStart(getLocalProperties());
			// The cloud token kept by the system, not in plain text (before the first read of the settings): Windows' data
			// protection, the macOS Keychain, the Linux desktop's keyring; without one (a Linux with no desktop) the
			// settings file is private to its owner. One still in plain text is protected now
			SecretProtector protector = WindowsDpapiProtector.ifAvailable();
			if (protector == null) {
				protector = MacKeychainProtector.ifAvailable();
			}
			if (protector == null) {
				protector = LinuxKeyringProtector.ifAvailable();
			}
			LocalPropertiesService.setSecretProtector(protector);
			try {
				getLocalProperties().protectSecrets();
			} catch (RuntimeException e) {
				logger.warn("The cloud token could not be protected", e);
			}
			// Once: the single cloud project of the versions before becomes the first of the cloud projects (by folder)
			try {
				getLocalProperties().migrateCloudSettings();
			} catch (RuntimeException e) {
				logger.error("The cloud project could not be moved to the cloud projects list", e);
			}
			// After Sentry, whose handler it wraps : a file chooser broken by the Windows shell falls back to plain folders
			ShellFolderFallback.installUncaughtExceptionHandler();

			// One font for the Swing windows left, whatever the language
			CollectEarthUtils.setDefaultUiFont();

			// Something on the screen from the first moment until the main window opens: starting takes from a few
			// seconds to a minute, and a restart (another project, a setting) has closed the old windows meanwhile. In the
			// language of the settings, which the Spring context sets again later (AppShell)
			Messages.setLocale(getLocalProperties().getUiLanguage().getLocale());
			StartupProgressWindow.show(StartupProgressWindow.startTitle());

			String doubleClickedProjectFile = null;

			if (args != null && args.length == 1) {
				// Java gives the arguments on Windows through the system's code page: a letter it lacks (another alphabet,
				// an accent written apart) arrives as "?", which no Windows name has. Found again when it can be
				doubleClickedProjectFile = LostCharacters.repaired(args[0]);
			} else if (getProjectsService().getProjectList().size() == 0) {
				doubleClickedProjectFile = "resources/demo_survey.cep";
			}

			if (SystemUtils.IS_OS_MAC || SystemUtils.IS_OS_MAC_OSX) {
				handleMacStartup(doubleClickedProjectFile);
			} else {
				startCollectEarth(doubleClickedProjectFile);
			}

		} catch (final Exception e) {
			logger.error("The server could not start", e); //$NON-NLS-1$
			System.exit(1);
		} finally {
			closeSplash();
		}
	}

	private static void initializeSentry() {
		try {
			String releaseName = UpdateIniUtils.getVersionNameInstalled();

			Sentry.init(options -> {
				options.setDsn( ErrorReports.SENTRY_DSN );
				options.setRelease(releaseName);
				// A full disk is no fault of Collect Earth: the first of a session only, not one per save (DiskFull)
				options.setBeforeSend((event, hint) -> DiskFull.in(event.getThrowable()) && !DiskFull.firstReport() ? null : event);
				} );
			if (!StringUtils.isEmpty(UpdateIniUtils.getVersionReleaseDateInstalled())) {
				Sentry.setTag("ReleaseDate", UpdateIniUtils.getVersionReleaseDateInstalled());
			}
			if (!StringUtils.isEmpty(getLocalProperties().getOperator())) {
				User user = new User();
				user.setUsername(getLocalProperties().getOperator());
				Sentry.setUser(user);
			}

		} catch (Exception e) {
			logger.error("Error initializing Sentry logger", e);
		}
	}

	/** The CEP files macOS asked to open before the server was up: the start opens the first, macServerStarted sends the rest */
	static final List<String> macFilesAtStart = new ArrayList<>();
	static boolean macServerReady;
	private static final Object MAC_OPEN_LOCK = new Object();

	/**
	 * Registers the dock icon and the opening of double-clicked CEP files, then starts Collect Earth with the file
	 * macOS sent, if any.
	 * 
	 * @param doubleClickedProjectFile Project file (CEP) of the command line, or the demo when there is no project
	 * @throws Exception Throws Exception when the process fails to open the file
	 *                   double-clicked. Initializes the server in any case
	 */
	public static void handleMacStartup(String doubleClickedProjectFile) throws Exception {
		try {
			setMacDockIconAndOpenFileHandler();
			// macOS sends the file a double-click launched Collect Earth with only after the handler is set, and never
			// says that none is coming: wait for it
			Thread.sleep(2000);
		} catch (InterruptedException e) {
			// Stopped while waiting: Collect Earth starts all the same (finally), and the interruption is kept
			Thread.currentThread().interrupt();
			logger.warn("Interrupted while waiting for the double-clicked CEP file in Mac OS X", e);
		} catch (Exception e) {
			logger.error("Error while defining the double-click behaviour on CEP files in Mac OS X", e);
		} finally {
			String macFile;
			synchronized (MAC_OPEN_LOCK) {
				macFile = macFilesAtStart.isEmpty() ? null : macFilesAtStart.remove(0);
			}
			logger.info("Collect Earth started in Mac OS X with the CEP file {}", macFile != null ? macFile : doubleClickedProjectFile);
			startCollectEarth(macFile != null ? macFile : doubleClickedProjectFile);
		}
	}

	private static void setMacDockIconAndOpenFileHandler() {
		if (Taskbar.isTaskbarSupported() && Taskbar.getTaskbar().isSupported(Taskbar.Feature.ICON_IMAGE)) {
			Taskbar.getTaskbar().setIconImage(new ImageIcon("images/dockIconMac.png").getImage()); //$NON-NLS-1$
		}
		if (Desktop.isDesktopSupported() && Desktop.getDesktop().isSupported(Desktop.Action.APP_OPEN_FILE)) {
			Desktop.getDesktop().setOpenFileHandler(event -> event.getFiles().forEach(file -> openFileFromMac(file.getAbsolutePath())));
		}
		// A click on the Dock icon opens the window, as starting Collect Earth again does (OpenWindowServlet)
		if (Desktop.isDesktopSupported() && Desktop.getDesktop().isSupported(Desktop.Action.APP_EVENT_REOPENED)) {
			Desktop.getDesktop().addAppEventListener((AppReopenedListener) event -> openWindowFromDock());
		}
	}

	private static void openWindowFromDock() {
		try {
			if (serverController != null && serverController.getContext() != null) {
				serverController.getContext().getBean(AppShell.class).openInBackground();
			}
		} catch (RuntimeException e) {
			logger.warn("The window could not be opened from the Dock", e); //$NON-NLS-1$
		}
	}

	/**
	 * Whether macOS opens .cep files with Collect Earth: when the installer added the document type to the launcher it
	 * runs from (CollectEarthMain.xml), not in a development run or an installation made before that.
	 */
	static boolean macOpensCepFiles(File installFolder) {
		File infoPlist = new File(installFolder, "CollectEarth-launcher.app/Contents/Info.plist"); //$NON-NLS-1$
		try {
			// Binary or XML plist alike: the key is stored as plain ASCII in both
			return infoPlist.isFile() && new String(Files.readAllBytes(infoPlist.toPath()), StandardCharsets.ISO_8859_1)
					.contains("CFBundleTypeExtensions"); //$NON-NLS-1$
		} catch (IOException e) {
			return false;
		}
	}

	static void openFileFromMac(String projectFile) {
		synchronized (MAC_OPEN_LOCK) {
			if (!macServerReady) {
				// No server to send it to yet (a request now was refused and the file lost)
				macFilesAtStart.add(projectFile);
				return;
			}
		}
		sendProjectFile(projectFile);
	}

	private static void sendProjectFile(String projectFile) {
		try {
			openProjectFileInRunningCollectEarth(projectFile);
		} catch (IOException e) {
			logger.error("Error opening CEP file {}", projectFile, e);
		}
	}

	/** Sends the CEP files macOS asked to open while the server was starting; nothing on the other systems */
	static void macServerStarted() {
		List<String> pending;
		synchronized (MAC_OPEN_LOCK) {
			macServerReady = true;
			pending = new ArrayList<>(macFilesAtStart);
			macFilesAtStart.clear();
		}
		if (!pending.isEmpty()) {
			// Loading a project restarts the server: not inside the event of its start
			new Thread(() -> pending.forEach(EarthApp::sendProjectFile), "macOpenFiles").start(); //$NON-NLS-1$
		}
	}

	/** The project's files prepared (KmlGeneratorService.prepareProjectFiles); a problem is shown as a notice. */
	public void prepareProjectFiles() {
		try {
			getKmlGeneratorService().prepareProjectFiles();
		} catch (final KmlGenerationException e) {
			// The message is HTML of our own (the plot file's path escaped)
			logger.warn("The project's files are not ready: {}", e.getMessage()); //$NON-NLS-1$
			notify(Notice.ERROR, Messages.getString("NoticesPage.server.plots") + "<br/>" + StringUtils.defaultString(e.getMessage())); //$NON-NLS-1$ //$NON-NLS-2$
		} catch (final Exception e) {
			logger.error("Could not prepare the project's files", e); //$NON-NLS-1$
			notify(Notice.ERROR, Messages.getString("NoticesPage.server.plots") + "<br/>" + StringEscapeUtils.escapeHtml4(String.valueOf(e.getMessage()))); //$NON-NLS-1$ //$NON-NLS-2$
		}
	}

	/**
	 * What the Swing window showed in a dialog of its own, as a notice of the pages (NoticeService), through the context
	 * that is running; a Swing dialog when there is none yet, as before.
	 */
	public static void notify(String severity, String htmlMessage) {
		notify(severity, "Collect Earth", htmlMessage); //$NON-NLS-1$
	}

	/**
	 * @param htmlMessage the message, as HTML: a text of Messages written for the Swing dialogs may come wrapped in
	 *        html tags, which are taken off
	 */
	public static void notify(String severity, String title, String htmlMessage) {
		String body = htmlMessage.replaceFirst("^\\s*<html>", "").replaceFirst("</html>\\s*$", ""); //$NON-NLS-1$ //$NON-NLS-2$ //$NON-NLS-3$ //$NON-NLS-4$
		NoticeService notices = null;
		try {
			if (serverController != null && serverController.getContext() != null) {
				notices = serverController.getContext().getBean(NoticeService.class);
			}
		} catch (RuntimeException e) {
			logger.warn("No notice service to show the message with: {}", e.getMessage()); //$NON-NLS-1$
		}
		if (notices != null) {
			notices.post(new Notice("server", severity, title, body).html()); //$NON-NLS-1$
		} else {
			showMessage("<html>" + body + "</html>", title); //$NON-NLS-1$ //$NON-NLS-2$
		}
	}

	/** What the person is told of a project file double-clicked that is not there, with the way to open it instead */
	static String projectNotFound(String path) {
		return MessageFormat.format(Messages.getString("EarthApp.projectNotFound"), path, //$NON-NLS-1$
				Messages.getString("CollectEarthWindow.10") + " \u203a " + Messages.getString("CollectEarthMenu.0")); //$NON-NLS-1$ //$NON-NLS-2$ //$NON-NLS-3$
	}

	public static void openProjectFileInRunningCollectEarth(String doubleClickedProjecFile) throws IOException {
		final File projectFile = new File(doubleClickedProjecFile);

		if (!projectFile.exists()) {
			// Nothing happened at all before: the running Collect Earth was not even asked
			logger.warn("The project file double-clicked was not found: {}", doubleClickedProjecFile); //$NON-NLS-1$
			JOptionPane.showMessageDialog(null, projectNotFound(doubleClickedProjecFile), "Collect Earth", JOptionPane.WARNING_MESSAGE); //$NON-NLS-1$
		}
		if (projectFile.exists()) {

			String hostAddress = runningServerAddress();

			URL loadProjectFileInRunningCE = new URL(hostAddress + LoadProjectFileServlet.SERVLET_NAME + "?" //$NON-NLS-1$
					+ LoadProjectFileServlet.PROJECT_FILE_PARAMETER + "=" + //$NON-NLS-1$
					URLEncoder.encode(doubleClickedProjecFile, StandardCharsets.UTF_8.name()));
			URLConnection urlConn = loadProjectFileInRunningCE.openConnection();
			// Without these the process that is starting waited for ever when the running instance does not answer,
			// with nothing on screen but the splash
			urlConn.setConnectTimeout(5000);
			urlConn.setReadTimeout(5000);

			try (BufferedReader in = new BufferedReader(new InputStreamReader(urlConn.getInputStream()))) {
				String inputLine;
				while ((inputLine = in.readLine()) != null) {
					logger.info(inputLine);
				}
			}

		}
	}

	/** Asks the running Collect Earth to open its window (OpenWindowServlet), as its tray icon would. */
	static void openWindowInRunningCollectEarth() throws IOException {
		String hostAddress = runningServerAddress();
		HttpURLConnection connection = (HttpURLConnection) new URL(hostAddress + OpenWindowServlet.SERVLET_NAME).openConnection();
		connection.setConnectTimeout(5000);
		connection.setReadTimeout(5000);
		try {
			int status = connection.getResponseCode();
			if (status != HttpURLConnection.HTTP_ACCEPTED) {
				throw new IOException("The running Collect Earth answered HTTP " + status); //$NON-NLS-1$
			}
		} finally {
			connection.disconnect();
		}
	}

	/** The Collect Earth of this computer, where it listens (not the remote server of CLIENT_MODE) */
	static String runningServerAddress() {
		return ServerController.getHostAddress(LocalPropertiesService.LOCAL_HOST, ServerController.listeningPort(getLocalProperties()));
	}

	private static boolean isAnotherCollectEarthRunning(LocalPropertiesService localProperties) {
		boolean alreadyRunning = false;
		final String port = ServerController.listeningPort(localProperties);
		try {
			new Socket(LocalPropertiesService.LOCAL_HOST, Integer.parseInt(port)).close(); // $NON-NLS-1$
			// If here there is something is serving on port 8028
			// So stop it
			logger.warn("There is a server already running {}", port); //$NON-NLS-1$
			alreadyRunning = true;
		} catch (final IOException e) {
			// Nothing there, so OK to proceed
			logger.info("There is no server running in port {}", port); //$NON-NLS-1$
			alreadyRunning = false;
		} catch (final NumberFormatException e) {
			// Nothing there, so OK to proceed
			logger.info("Error parsing integer value {}", port); //$NON-NLS-1$
			alreadyRunning = false;
		}
		return alreadyRunning;
	}

	public static void quitServer() {
		BackupSqlLiteService backup = backupService();
		try {
			serverController.stopServer();
		} catch (Exception e) {
			logger.error("Error stoping server", e); //$NON-NLS-1$
		}
		if (backup != null) {
			try {
				// QuitService exits 5 s after asking for the stop, done or not: the JVM waits for its shutdown hooks
				Runtime.getRuntime().addShutdownHook(new Thread(backup::backup, "Backup database")); //$NON-NLS-1$
			} catch (IllegalStateException e) {
				logger.warn("No automatic backup: Collect Earth exited before its server stopped"); //$NON-NLS-1$
			}
		}
	}

	/** Taken before the server stops, which closes the Spring context; null when there is none */
	private static BackupSqlLiteService backupService() {
		try {
			return serverController.getContext() == null ? null : serverController.getContext().getBean(BackupSqlLiteService.class);
		} catch (RuntimeException e) {
			logger.warn("No automatic backup: {}", e.getMessage()); //$NON-NLS-1$
			return null;
		}
	}

	/** Prepares the project's files again (prepareProjectFiles) and opens the plots again. */
	private static synchronized void preparePlotsAndOpen() throws IOException, KmlGenerationException {
		earthApp.getKmlGeneratorService().prepareProjectFiles();
		earthApp.openLeafletMap();
	}

	/**
	 * Prepares the project's files again and opens the plots again, on a thread of its own, after the settings were
	 * applied, data imported or plots deleted. A failure is logged, and so reported to Sentry, and shown on the page as
	 * a notice: the user would otherwise see the old plots and not know why.
	 */
	public static void reloadPlots() {
		new Thread("Reload plots") { //$NON-NLS-1$
			@Override
			public void run() {
				try {
					preparePlotsAndOpen();
				} catch (KmlGenerationException e) {
					// What the project lacks (the plot file, a WGS84 survey), said in HTML of our own as at start
					// (prepareProjectFiles): escaped again, its path or line breaks showed as code
					logger.warn("The project's files are not ready: {}", e.getMessage()); //$NON-NLS-1$
					EarthApp.notify(Notice.ERROR, Messages.getString("NoticesPage.server.plots") + "<br/>" //$NON-NLS-1$ //$NON-NLS-2$
							+ StringUtils.defaultString(e.getMessage()));
				} catch (Exception e) {
					logger.error("Error reloading the plots", e); //$NON-NLS-1$
					EarthApp.notify(Notice.ERROR, Messages.getString("NoticesPage.server.plots") + "<br/>" //$NON-NLS-1$ //$NON-NLS-2$
							+ StringEscapeUtils.escapeHtml4(StringUtils.abbreviate(StringUtils.defaultString(e.getMessage(), e.toString()), 300)));
				}
			}
		}.start();
	}

	public static void restart() {
		try {
			// The pages close with this process: until the new one opens its window, this one says what goes on
			StartupProgressWindow.show(Messages.getString("StartupWindow.restarting")); //$NON-NLS-1$
			StartupProgressWindow.step(Messages.getString("StartupWindow.saving")); //$NON-NLS-1$
			BackupSqlLiteService backup = backupService();
			try {
				serverController.stopServer();
			} catch (final Exception e) {
				// Jetty throws a TimeoutException when a request is still open after its stop timeout, having stopped
				// everything all the same: relaunch anyway, or the restart ends with no Collect Earth at all
				logger.warn("The server did not stop cleanly, relaunching all the same", e); //$NON-NLS-1$
			}
			// Before the relaunch: the new process writes the database as soon as it starts
			if (backup != null) {
				backup.backup();
			}
			if (QuitService.isQuitAsked()) {
				// The user quit while restarting: QuitService left the stop to this thread, so end here
				System.exit(0);
			}
			StartupProgressWindow.step(Messages.getString("StartupWindow.relaunching")); //$NON-NLS-1$
			relaunch();

		} catch (final Exception e) {
			logger.error("Error while restarting Collect Earth", e); //$NON-NLS-1$
			// The server may be stopped and QuitService.STOPPING is set: this process could neither serve nor quit
			System.exit(1);
		}
	}

	/**
	 * Re-creating the embedded Jetty/Spring web context in-process (as {@link #restart()} used
	 * to do by calling {@link #startServer(String)} again) fails: Spring proxies non-interface
	 * DAOs (e.g. {@code CodeListItemDao}) with CGLIB, which cannot redefine the same generated
	 * proxy class a second time in the same classloader and throws a {@link LinkageError} (see
	 * {@code ServerController#isContextReloadFailure}). So instead of reloading in-process,
	 * restarting relaunches Collect Earth as a brand-new JVM process using the same command line
	 * that started this one, then exits this process. Whatever project/property change triggered
	 * the restart has already been persisted to disk by that point, so the new process picks it
	 * up on normal startup exactly as if Collect Earth had just been launched.
	 */
	private static void relaunch() throws IOException {
		final String javaBin = System.getProperty("java.home") + File.separator + "bin" + File.separator //$NON-NLS-1$ //$NON-NLS-2$
				+ (SystemUtils.IS_OS_WINDOWS ? "java.exe" : "java"); //$NON-NLS-1$ //$NON-NLS-2$

		final java.util.List<String> command = new java.util.ArrayList<>();
		command.add(javaBin);
		for (String jvmArg : java.lang.management.ManagementFactory.getRuntimeMXBean().getInputArguments()) {
			// Debug-agent flags (e.g. added by an IDE launch) must not be propagated: the relaunched
			// process would try to reuse the same JDWP transport socket as this one and fail with
			// "JDWP Transport dt_socket failed to initialize" instead of starting.
			if (!jvmArg.startsWith("-agentlib:jdwp") && !jvmArg.startsWith("-Xrunjdwp") //$NON-NLS-1$ //$NON-NLS-2$
					&& !jvmArg.startsWith("-D" + StartupProgressWindow.RESTARTING_PROPERTY + "=")) { //$NON-NLS-1$ //$NON-NLS-2$
				command.add(jvmArg);
			}
		}
		// The new process says "Restarting" rather than "Starting" in its window while it starts
		command.add("-D" + StartupProgressWindow.RESTARTING_PROPERTY + "=true"); //$NON-NLS-1$ //$NON-NLS-2$

		final String classpath = System.getProperty("java.class.path"); //$NON-NLS-1$
		if (isExecutableJar(classpath)) {
			// Launched with "java -jar CollectEarth.jar": relaunch the same way so the jar's
			// manifest Class-Path entries (the lib/ dependencies) are honored again, which the
			// JVM only does for -jar launches and not for -cp launches.
			command.add("-jar"); //$NON-NLS-1$
			command.add(classpath);
		} else {
			command.add("-cp"); //$NON-NLS-1$
			command.add(classpath);
			command.add(EarthApp.class.getName());
		}

		logger.info("Relaunching Collect Earth: {}", command); //$NON-NLS-1$

		// The output of the new process goes to a file of its own : it used to be inherited, and this process, which is the
		// only thing holding that console, exits a line later, so a new process that refused to start said so to nobody
		final File relaunchLog = new File(FolderFinder.getCollectEarthDataFolder(), RELAUNCH_LOG_FILE);
		final Process relaunched = new ProcessBuilder(command)
				.directory(new File(System.getProperty("user.dir"))) //$NON-NLS-1$
				.redirectErrorStream(true)
				.redirectOutput(relaunchLog)
				.start();

		if (hasEndedAlready(relaunched)) {
			// A command line that the JVM refuses ( a jar with no main class, a class path that is too long for Windows )
			// fails in the first moment. Say so : the window of this process is gone by now, so without this the user is
			// left with no Collect Earth and no reason
			logger.error("Collect Earth could not be restarted, the new process ended with code {} : {}", //$NON-NLS-1$
					relaunched.exitValue(), readRelaunchLog(relaunchLog));
			StartupProgressWindow.close();
			showMessageAndWait(Messages.getString("EarthApp.relaunchFailed"), //$NON-NLS-1$
					Messages.getString("EarthApp.relaunchFailedTitle")); //$NON-NLS-1$
		}

		System.exit(0);
	}

	/**
	 * A class path of a single jar is only worth a -jar launch when that jar can be started : the temporary jar that some
	 * IDEs pass to work around the length limit of the Windows command line holds a Class-Path and no Main-Class, and
	 * "java -jar" of it ends with "no main manifest attribute".
	 */
	private static boolean isExecutableJar(String classpath) {
		if (classpath == null || !classpath.endsWith(".jar") || classpath.contains(File.pathSeparator)) { //$NON-NLS-1$
			return false;
		}
		try (java.util.jar.JarFile jar = new java.util.jar.JarFile(classpath)) {
			return jar.getManifest() != null
					&& jar.getManifest().getMainAttributes().getValue(java.util.jar.Attributes.Name.MAIN_CLASS) != null;
		} catch (IOException e) {
			logger.warn("Could not read the manifest of " + classpath + ", relaunching with the class path instead", e); //$NON-NLS-1$ //$NON-NLS-2$
			return false;
		}
	}

	private static boolean hasEndedAlready(Process relaunched) {
		try {
			return relaunched.waitFor(RELAUNCH_GRACE_SECONDS, TimeUnit.SECONDS);
		} catch (InterruptedException e) {
			Thread.currentThread().interrupt();
			return false;
		}
	}

	private static String readRelaunchLog(File relaunchLog) {
		try {
			return new String(Files.readAllBytes(relaunchLog.toPath()), StandardCharsets.UTF_8).trim();
		} catch (IOException e) {
			return "the output of the new process could not be read from " + relaunchLog.getAbsolutePath(); //$NON-NLS-1$
		}
	}

	/**
	 * showMessage posts the dialog and returns, which System.exit would then cut short
	 */
	private static void showMessageAndWait(String message, String title) {
		try {
			SwingUtilities.invokeAndWait(
					() -> JOptionPane.showMessageDialog(null, message, title, JOptionPane.ERROR_MESSAGE));
		} catch (InterruptedException e) {
			Thread.currentThread().interrupt();
		} catch (Exception e) {
			logger.error("Error showing message", e); //$NON-NLS-1$
		}
	}

	private static LocalPropertiesService nonManagedPropertiesService;

	public static LocalPropertiesService getLocalProperties() {
		if (serverController == null || serverController.getContext() == null) {
			if (nonManagedPropertiesService == null) {
				nonManagedPropertiesService = new LocalPropertiesService();
			}
			return nonManagedPropertiesService;
		} else {
			return serverController.getContext().getBean(LocalPropertiesService.class);
		}
	}

	private static EarthProjectsService getProjectsService() {
		if (serverController != null) {
			return serverController.getContext().getBean(EarthProjectsService.class);
		} else {
			final EarthProjectsService earthProjectsService = new EarthProjectsService();
			earthProjectsService.init(getLocalProperties());
			return earthProjectsService;
		}
	}

	private KmlGeneratorService getKmlGeneratorService() {
		if (serverController != null) {
			return serverController.getContext().getBean(KmlGeneratorService.class);
		} else {
			throw new IllegalStateException("The server must be initialized before this method is called"); //$NON-NLS-1$
		}
	}

	private static void startCollectEarth(final String doubleClickedProjectFile) throws Exception {
		logger.info("START - Server Initilization"); //$NON-NLS-1$
		final boolean ceAlreadyOpen = isAnotherCollectEarthRunning(getLocalProperties());

		if (ceAlreadyOpen) {
			closeSplash();
			StartupProgressWindow.close();
			// If the user double clicked on a project file while Collect Earth is running
			// then load the project in the running Collect Earth
			if (doubleClickedProjectFile != null) {
				// isAnotherCollectEarthRunning only proves that something accepted a TCP connection on the port; it
				// cannot tell Collect Earth from any other program, and a dying instance still answers the socket
				// while refusing the request. When the hand-over failed the IOException used to reach main, which
				// logged "The server could not start" and exited with the splash already closed: the interpreter saw
				// nothing at all and the report named the wrong cause. The 503 seen in the field is this case.
				try {
					openProjectFileInRunningCollectEarth(doubleClickedProjectFile);
				} catch (IOException e) {
					final String port = ServerController.listeningPort(getLocalProperties());
					logger.warn("Port {} is in use but the project file was not accepted : {}", port, e.getMessage()); //$NON-NLS-1$
					JOptionPane.showMessageDialog(null,
							MessageFormat.format(Messages.getString("EarthApp.74"), port, e.getMessage()), //$NON-NLS-1$
							"Collect Earth", JOptionPane.WARNING_MESSAGE); //$NON-NLS-1$
					System.exit(1);
				}
			} else {
				// Started again: the running Collect Earth opens its window, which is how it is got back on a desktop
				// with no tray icon. Only when it does not answer is the user told it is running
				try {
					openWindowInRunningCollectEarth();
					logger.info("Collect Earth is already running: its window was opened"); //$NON-NLS-1$
					System.exit(0);
				} catch (IOException e) {
					logger.warn("Port in use, but the window of the running Collect Earth could not be opened : {}", e.getMessage()); //$NON-NLS-1$
					JOptionPane.showMessageDialog(null, Messages.getString("EarthApp.11"), "Collect Earth",
							JOptionPane.WARNING_MESSAGE);
					logger.warn("Closing CE - port already in use");
					System.exit(1);
				}
			}
		} else {

			startServer(doubleClickedProjectFile);

		}

		GAlogger.logGAnalytics("StartCollectEarth");
	}

	public static void startServer(final String doubleClickedProjectFile) throws Exception {
		earthApp = new EarthApp();

		// Load the double-clicked CEP file before the survey manager is instantiated by
		// the server start-up
		earthApp.loadProjectIfDoubleClicked(doubleClickedProjectFile);

		final PropertyChangeListener listener = getServerPropertyChangeListener();
		serverStartAndOpenGe(listener);
	}

	private static PropertyChangeListener getServerPropertyChangeListener() {
		return evt -> {
			Object initializationEvent = evt.getNewValue();

			if (initializationEvent.equals(ServerInitializationEvent.SERVER_FAILED_TO_RESTART_EVENT)) {
				handleFatalRestartFailure();
				return;
			}

			if (initializationEvent.equals(ServerInitializationEvent.SERVER_STARTED_NO_DB_CONNECTION_EVENT)) {
				// No window can open, and Jetty keeps the port: every later start would find it "already running"
				logger.error("Collect Earth could not connect to its database. Exiting in a controlled manner."); //$NON-NLS-1$
				exitAfterError("<html>" + Messages.getString("NoticesPage.server.noDb") + "</html>", "Collect Earth"); //$NON-NLS-1$ //$NON-NLS-2$ //$NON-NLS-3$ //$NON-NLS-4$
				return;
			}

			if (initializationEvent.equals(ServerInitializationEvent.SERVER_STARTED_WITH_DATABASE_CHANGE_EVENT)) {
				notify(Notice.WARNING, Messages.getString("NoticesPage.server.dbFallback")); //$NON-NLS-1$
			}

			if (!initializationEvent.equals(ServerInitializationEvent.SERVER_STOPPED_EVENT)) {
				try {
					StartupProgressWindow.step(Messages.getString("StartupWindow.window")); //$NON-NLS-1$
					// The main window opens on a thread of its own, which closes the progress window (inServerContext).
					// It does not wait for the project's files, prepared meanwhile: its plots map reads the plot file
					// (LeafletMapController.plotsGeoJson)
					earthApp.openLeafletMap();
					macServerStarted();
					// The announcements and the update offer are StartupNotices' now, a bean of the context
					closeSplash();
					prepareProjectFilesAtStart();
				} catch (final Exception e) {
					StartupProgressWindow.close();
					logger.error("Error opening the main window", e); //$NON-NLS-1$
				}
			}
		};
	}

	/**
	 * The project's files prepared, on a thread of its own while the main window opens, then, in a cloud project, the
	 * plot file assigned to the collector. A failure is logged and shown as a notice (prepareProjectFiles).
	 */
	private static void prepareProjectFilesAtStart() {
		final EarthApp app = earthApp;
		new Thread(() -> {
			// The lock of preparePlotsAndOpen: a reload asked meanwhile (settings applied, the assigned plot file) waits
			// for this one instead of copying the same files at the same time
			synchronized (EarthApp.class) {
				app.prepareProjectFiles();
			}
			setUpAssignedPlotFile();
		}, "Prepare the project's files").start(); //$NON-NLS-1$
	}

	/**
	 * In a cloud project, the person's plots are asked for at each start (MyPlotsService: the copy kept up to date, a
	 * training set waiting offered); an older server, which has none, gives the plot file assigned to the collector at
	 * the first start after a join, or a notice says what to do (AssignedPlotFileSetup). On a thread of its own, so the
	 * window does not wait for the server.
	 */
	private static void setUpAssignedPlotFile() {
		final ServerController controller = serverController;
		if (controller == null || controller.getContext() == null) {
			return;
		}
		Thread thread = new Thread(() -> {
			try {
				MyPlotsService.Outcome outcome = controller.getContext().getBean(MyPlotsService.class).atStart();
				if (outcome == MyPlotsService.Outcome.OLDER_SERVER) {
					controller.getContext().getBean(AssignedPlotFileSetup.class).run();
				} else if (outcome != MyPlotsService.Outcome.NOT_CLOUD && outcome != MyPlotsService.Outcome.NOT_MEMBER) {
					// A training over is cleaned up, then a new one is opened or offered
					controller.getContext().getBean(TrainingPlotFiles.class).run();
				}
			} catch (BeanCreationNotAllowedException e) {
				// Collect Earth closed or restarted before the setup ran: the next start does it (Sentry JAVA-COLLECT-EARTH-57C)
				logger.info("No assigned plot file setup: Collect Earth is closing"); //$NON-NLS-1$
			} catch (RuntimeException e) {
				logger.error("Error setting up the assigned plot file", e); //$NON-NLS-1$
			}
		}, "Assigned plot file"); //$NON-NLS-1$
		thread.setDaemon(true);
		thread.start();
	}

	/**
	 * Called when the embedded server could not be restarted (typically because the Spring web context cannot
	 * be reloaded in-process after a project/configuration change). Informs the user and shuts Collect Earth
	 * down in a controlled manner instead of leaving an orphan process running with no window.
	 */
	private static void handleFatalRestartFailure() {
		logger.error("Collect Earth could not restart after a configuration/project change. Exiting in a controlled manner."); //$NON-NLS-1$
		exitAfterError(Messages.getString("EarthApp.restartFailed"), Messages.getString("EarthApp.restartFailedTitle")); //$NON-NLS-1$ //$NON-NLS-2$
	}

	/** There is no server to show a page with: a dialog, then the exit, which stops Jetty and frees the port */
	private static void exitAfterError(String message, String title) {
		closeSplash();
		StartupProgressWindow.close();
		SwingUtilities.invokeLater(() -> {
			try {
				JOptionPane.showMessageDialog(null, message, title, JOptionPane.ERROR_MESSAGE);
			} finally {
				System.exit(1);
			}
		});
	}

	private void loadProjectIfDoubleClicked(String doubleClickedProjectFile) {
		try {
			if (doubleClickedProjectFile != null) {

				final File projectFile = new File(doubleClickedProjectFile);

				if (projectFile.exists()) {
					getProjectsService().loadCompressedProjectFile(projectFile);
				} else {
					// Said, where Collect Earth used to start with the project before and nothing else
					logger.warn("The project file double-clicked was not found: {}", doubleClickedProjectFile); //$NON-NLS-1$
					notify(Notice.ERROR, StringEscapeUtils.escapeHtml4(projectNotFound(doubleClickedProjectFile)));
				}
			}
		} catch (final Exception e) {
			showMessage(Messages.getString("EarthApp.59")); //$NON-NLS-1$
			logger.error(Messages.getString("EarthApp.59"), e);//$NON-NLS-1$
		}
	}

	private static void serverStartAndOpenGe(PropertyChangeListener listener) throws Exception {
		serverController = new ServerController();
		serverController.removeAllPropertyChangeListeners();
		serverController.startServer(listener);

		// Inform Mac OS users of the issues about opening CEP files in the Mac version
		// of CE
		if (SystemUtils.IS_OS_MAC_OSX && !macOpensCepFiles(new File(System.getProperty("user.dir")))) { //$NON-NLS-1$
			notify(Notice.INFO, Messages.getString("EarthApp.73"), "<b>" //$NON-NLS-1$ //$NON-NLS-2$
					+ Messages.getString("EarthApp.70") + "</b>: " //$NON-NLS-2$
					+ Messages.getString("EarthApp.71") + Messages.getString("EarthApp.72") + "<b>" //$NON-NLS-3$
					+ Messages.getString("CollectEarthWindow.10") + " -> " //$NON-NLS-2$
					+ Messages.getString("CollectEarthMenu.0") + "</b>"); //$NON-NLS-2$
		}
	}

	public static void showMessage(String message) {
		showMessage(message, "Collect Earth");

	}

	public static void showMessage(String message, String title) {
		SwingUtilities.invokeLater(() -> {
			try {
				// Build the dialog explicitly (instead of JOptionPane.showMessageDialog) so it can be
				// forced always-on-top and brought to front. Otherwise, at start-up it can be painted
				// behind the always-on-top splash screen / Google Earth window: only its middle shows,
				// the OK button and title bar are covered, and because it is modal the whole application
				// freezes with no way to dismiss it.
				JOptionPane pane = new JOptionPane(message, JOptionPane.WARNING_MESSAGE);
				JDialog dialog = pane.createDialog(null, title);
				dialog.setDefaultCloseOperation(JDialog.DISPOSE_ON_CLOSE);
				dialog.setModal(true);
				dialog.setAlwaysOnTop(true);
				dialog.setLocationRelativeTo(null);
				dialog.toFront();
				dialog.setVisible(true);
				dialog.dispose();
			} catch (Exception e) {
				logger.error("Error showing message", e);
			}
		});
	}

	private void openLeafletMap() {
		inServerContext("the Leaflet plots map", context -> { //$NON-NLS-1$
			context.getBean(BrowserService.class).openLeafletMap();
			// Into its place on the screens
			context.getBean(WindowLayoutService.class).arrange();
		});
	}

	/**
	 * Opens {@code what} with the beans of the server, on a thread of its own: a browser takes seconds to start, and
	 * this runs on the thread that started the server or loaded the KML. A failure is logged.
	 */
	private void inServerContext(String what, Consumer<WebApplicationContext> opening) {
		new Thread("Open " + what) { //$NON-NLS-1$
			@Override
			public void run() {
				try {
					WebApplicationContext context = serverController == null ? null : serverController.getContext();
					if (context == null) {
						logger.error("Cannot open {}: the server is not initialized", what); //$NON-NLS-1$
						return;
					}
					opening.accept(context);
				} catch (final Exception e) {
					logger.error("Error opening {}", what, e); //$NON-NLS-1$
				} finally {
					// The main window is open (or could not be): the window that said Collect Earth was starting goes
					StartupProgressWindow.close();
				}
			}
		}.start();
	}

}
