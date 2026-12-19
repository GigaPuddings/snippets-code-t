export default {
  // Common
  common: {
    confirm: 'Confirm',
    cancel: 'Cancel',
    yes: 'Yes',
    no: 'No',
    on: 'On',
    off: 'Off',
    tip: 'Tip',
    warning: 'Warning',
    success: 'Success',
    failed: 'Failed',
    loading: 'Loading...',
    retry: 'Retry',
    preparing: 'Preparing...',
    save: 'Save',
    renameSuccess: 'Renamed successfully',
    delete: 'Delete',
    edit: 'Edit',
    copy: 'Copy',
    more: 'More',
    add: 'Add',
    search: 'Search',
    clear: 'Clear',
    reset: 'Reset',
    close: 'Close',
    prev: 'Previous',
    next: 'Next',
    start: 'Get Started',
    browse: 'Browse',
    quickStart: 'Quick Start',
    create: 'Create',
    empty: 'No data',
    inputTitle: 'Input',
    requiredField: 'This field is required',
    maxLengthExceeded: 'Length cannot exceed {max} characters',
    invalidInput: 'Invalid input',
    operationFailed: 'Operation failed'
  },

  workbenchHome: {
    title: 'Developer Workbench',
    description:
      'Manage your notes, code snippets, and developer tools in one place.',
    contentHint:
      'Notes and snippets in this workspace. The chart groups new files by creation date over the past seven days.',
    creationTrend:
      'Current files created each day over the past seven days, oldest first: {counts}',
    disabledPlugins: '{count} disabled',
    registered: '{count} registered',
    available: '{count} available',
    needsSetup: 'Needs setup',
    workspaceNotSet: 'Workspace is not configured',
    refresh: 'Refresh',
    refreshFailed:
      'Some data could not be refreshed. Previous results are kept where available. Select Refresh to retry.',
    dataUnavailable: 'Data unavailable',
    metrics: 'Workbench overview',
    recent: 'Recently Updated',
    viewAll: 'View All',
    noRecent: 'No notes or snippets in this workspace yet',
    recentUnavailable: 'Recent updates could not be loaded',
    openWorkspace: 'Open Workspace',
    configureWorkspace: 'Configure Workspace',
    quickActions: 'Quick Actions',
    systemStatus: 'Capability Status',
    manage: 'Manage'
  },

  workspaceStart: {
    title: 'A place for your ideas and code',
    description:
      'Write your first note or create a snippet to save code you use often.',
    subtitle:
      'Manage your notes and snippets as you build and organize your knowledge.',
    recent: 'Recently edited',
    loadFailed: 'Recent content could not be loaded. Please try again.'
  },

  // Setup Wizard
  setup: {
    welcome: 'Welcome',
    dataLocation: 'Workspace',
    paths: 'Paths',
    appDataStep: 'Data',
    workspaceStep: 'Workspace',
    pluginStep: 'Plugins',
    indexing: 'Indexing',
    complete: 'Complete',
    welcomeTitle: 'Welcome to Snippets Code',
    welcomeDesc:
      'A local-first workspace for frontend snippets and knowledge assets, built to capture, search, and reuse code.',
    versionLabel: 'Version',
    quickStart: 'Quick Start',
    createWorkspace: 'Create new workspace',
    createWorkspaceDesc:
      'Choose a location and create a new Markdown workspace.',
    create: 'Create',
    openWorkspace: 'Open workspace',
    openWorkspaceDesc:
      'Open an existing local folder as workspace (local or cloned).',
    open: 'Open',
    selectLanguage: 'Select Language',
    pathsTitle: 'Path Setup',
    pathsDesc:
      'Choose app data, Markdown workspace, and plugin install locations',
    appDataDir: 'App Data Directory',
    appDataDirDesc:
      'Stores the database, global settings, caches, and plugin runtime data.',
    defaultAppDataDir: 'Default App Data Directory (Recommended)',
    customAppDataDir: 'Custom App Data Directory',
    customAppDataDirDesc: 'Choose a folder for app data',
    workspaceDir: 'Markdown Workspace',
    workspaceDirDesc: 'Stores Markdown snippets and knowledge assets.',
    pluginInstallDir: 'Plugin Install Location',
    pluginInstallDirDesc:
      'Stores installed plugin packages. Plugin features take effect after install or enable completes.',
    defaultPluginInstallDir: 'Default Plugin Directory (Recommended)',
    customPluginInstallDir: 'Custom Plugin Directory',
    customPluginInstallDirDesc: 'Choose a folder for plugin packages',
    dataLocationTitle: 'Workspace Location',
    dataLocationDesc:
      'Choose where to store Markdown snippets and knowledge assets',
    defaultLocation: 'Default Workspace (Recommended)',
    customLocation: 'Custom Workspace',
    customLocationDesc: 'Choose a folder as your workspace',
    pathTip:
      'Creating a workspace will create the directory automatically. Opening a workspace requires an existing folder. Do not select protected system directories like Program Files.',
    indexTitle: 'First Indexing',
    indexDesc: 'Choose which search sources to enable and warm up after setup',
    localLauncherIndex: 'App and Bookmark Launcher',
    localLauncherIndexDesc:
      'Index local apps and browser bookmarks for quick launch and link opening.',
    desktopFilesIndex: 'Desktop File Search',
    desktopFilesIndexDesc:
      'Index common desktop files for direct search and preview.',
    cacheIcons: 'Cache Icons',
    cacheIconsDesc:
      'Cache app, bookmark, and desktop file icons so results are easier to scan.',
    indexTip:
      'Enabled indexes scan automatically after restart. You can adjust them later in plugin or general settings.',
    indexSummary: 'Index Settings',
    indexDisabled: 'All Off',
    selectDir: 'Please select a workspace directory',
    selectAppDataDir: 'Please select an app data directory',
    selectPluginInstallDir: 'Please select a plugin install directory',
    selectDirTitle: 'Select Workspace Directory',
    selectAppDataDirTitle: 'Select App Data Directory',
    selectPluginInstallDirTitle: 'Select Plugin Install Directory',
    completeTitle: 'Setup Complete',
    completeDesc: 'Initial setup is complete. You can start using the app now!',
    dataPath: 'Workspace Path',
    appDataPath: 'App Data Directory',
    workspacePath: 'Workspace Path',
    pluginInstallPath: 'Plugin Install Location',
    setupComplete: 'Setup Complete!',
    setupFailed: 'Setup Failed',
    pathError: 'Path setup failed'
  },

  // General Settings
  settings: {
    loadingRepository: 'Loading repository…',
    loadingRepositoryHint: 'Preparing plugins, settings, and workspace index',
    general: 'General Settings',
    searchSettings: 'Search settings',
    applicationSettings: 'Application',
    extensionSettings: 'Extensions',
    appearanceGroup: 'Appearance',
    applicationGroup: 'Startup and window',
    theme: 'Theme',
    themeDesc: 'Set the color theme for Snippets Code',
    themeLight: 'Light',
    themeDark: 'Dark',
    themeAuto: 'System',
    language: 'Language',
    languageDesc: 'Set the display language',
    languageChanged: 'Language changed',
    autoStart: 'Auto Start',
    autoStartDesc: 'Launch app when system starts',
    autoStartEnabled: 'Auto start enabled',
    autoStartDisabled: 'Auto start disabled',
    autoUpdateCheck: 'Auto Update Check',
    autoUpdateCheckDesc: 'Check for updates on app launch',
    autoUpdateEnabled: 'Auto update check enabled',
    autoUpdateDisabled: 'Auto update check disabled',
    autoHideOnBlur: 'Auto Hide on Blur',
    autoHideOnBlurDesc: 'Hide search window when it loses focus',
    autoHideEnabled: 'Auto hide enabled',
    autoHideDisabled: 'Auto hide disabled',
    editorLineHeight: 'Editor Line Spacing',
    editorLineHeightDesc: 'Adjust line spacing in the note editor',
    editorStickyHeadings: 'Show Current Heading When Scrolling',
    editorAiAssist: 'Enable Editor AI Assistant',
    editorAiAssistDesc:
      'Enable AI rewriting for selected text and the AI Assistant in the More menu for notes and snippets',
    editorStickyHeadingsDesc:
      'Show the current section heading in the breadcrumb after it scrolls out of view',
    exitApp: 'Exit App',
    exitAppDesc: 'Exit the application',
    exitAppConfirm: 'Are you sure you want to exit?',
    exitAppSuccess: 'Application exited',
    settingFailed: 'Setting failed',
    exitFailed: 'Exit failed',
    workbench: {
      menu: 'Workbench',
      title: 'Developer Workbench',
      servicesTitle: 'Service status',
      serviceNames: {
        workspace: 'Workspace',
        search: 'Universal search',
        plugins: 'Plugin platform',
        ai: 'AI services'
      },
      refresh: 'Refresh',
      loadFailed: 'Failed to refresh workbench status',
      workspaceNotSet: 'Not set',
      status: {
        ready: 'Ready',
        attention: 'Needs Attention',
        inactive: 'Inactive'
      },
      metrics: {
        content: 'Content Assets',
        contentMeta: '{snippets} snippets · {notes} notes',
        plugins: 'Enabled Plugins',
        pluginsMeta: '{total} installed',
        searchSources: 'Search Sources',
        searchSourcesMeta: '{failed} failed',
        aiProviders: 'Available AI Providers',
        aiProvidersMeta: '{total} registered',
        aiIdle: 'Local AI stopped when idle and starts on demand',
        aiIdleManual: 'Local AI stopped when idle. Start it in Settings'
      },
      layers: {
        workspace: 'Workspace',
        search: 'Universal Search',
        plugins: 'Plugin Platform',
        ai: 'AI Capability Layer'
      },
      stats: {
        path: 'Path',
        categories: 'Categories',
        sources: 'Sources',
        failed: 'Failed',
        timeout: 'Default Timeout',
        installed: 'Installed',
        enabled: 'Enabled',
        surfaces: 'Surfaces',
        providers: 'Providers',
        runningHealthy: 'Running and healthy',
        capabilities: 'Capabilities'
      },
      actions: {
        openWorkspace: 'Open workspace',
        data: 'Data',
        diagnostics: 'Diagnostics',
        plugins: 'Manage plugins',
        ai: 'AI Settings',
        chat: 'AI Chat'
      },
      capabilityTitle: 'Product Capabilities',
      capabilities: {
        screenshot: 'Screenshot',
        ocr: 'OCR',
        recorder: 'Recorder',
        translation: 'Translation',
        todo: 'Todo',
        wallpaper: 'Wallpaper',
        launcher: 'Launcher',
        localAi: 'Local AI',
        gitSync: 'Git Sync'
      },
      capabilityMeta: {
        ready: 'Available',
        disabled: 'Disabled',
        notInstalled: 'Not installed',
        resourceMissing: 'Missing resource'
      }
    },
    ai: {
      menu: 'AI Capabilities',
      title: 'AI Capabilities',
      refresh: 'Refresh',
      defaultProviders: 'Default Providers',
      defaultProvidersDesc:
        'Choose default services for the shared AI capability layer. Features that explicitly target Local AI keep their existing behavior.',
      providerCount: '{count} available providers',
      automatic: 'Automatic',
      pluginProvider: 'Plugin: {plugin}',
      coreProvider: 'Core capability',
      noProviders:
        'No AI providers are available. Enable Local AI or install an AI provider plugin first.',
      loadFailed: 'Failed to load AI providers',
      saved: 'AI provider preference saved',
      saveFailed: 'Failed to save AI provider preference',
      preferenceUnavailable: 'Saved provider "{provider}" is not available.',
      runtimeStatus: 'Provider Status',
      runtimeStatusDesc:
        'Inspect availability, model, and runtime state for enabled AI providers.',
      refreshStatus: 'Refresh Status',
      statusLoadFailed: 'Failed to refresh AI provider status',
      statusAvailable: 'Available',
      statusUnavailable: 'Unavailable',
      statusRunning: 'Running',
      statusHealthy: 'Healthy',
      modelName: 'Model: {model}',
      startProvider: 'Start',
      started: 'AI provider started',
      startFailed: 'Failed to start AI provider',
      capabilities: {
        chat: 'Chat',
        vision: 'Vision',
        translation: 'Translation'
      },
      capabilityDescriptions: {
        chat: 'Used for text chat, prompt enhancement, and assistant requests.',
        vision:
          'Used for image understanding, visual OCR, and screenshot recognition.',
        translation: 'Used for AI translation requests.'
      }
    },
    developer: {
      menu: 'Troubleshooting',
      title: 'Troubleshooting',
      recent: 'Recent issues',
      mode: 'Record detailed logs',
      loggingOff: 'Detailed logging is off.',
      modeOff:
        'Detailed logging is off. Turn it on to reproduce an issue. Existing records remain available.',
      modeOn:
        'Detailed logging is on. Reproduce the issue, then refresh diagnostics.',
      refresh: 'Refresh diagnostics',
      copy: 'Copy diagnostic summary',
      copyFull: 'Copy full report',
      openLogs: 'Open log folder',
      clearFrontend: 'Clear frontend records',
      generatedAt: 'Last checked {time}',
      normal: 'No issues found in this check',
      logsIncomplete:
        'Some backend logs could not be read. Available records are shown.',
      application: 'Application environment',
      windows: 'Windows',
      level: { error: 'Error', warn: 'Warning' },
      occurrences: '{count} occurrences',
      showAll: 'Show more records',
      showLess: 'Show fewer records',
      searchSources: 'Search sources',
      searchSourceTiming: 'Duration {duration} ms',
      searchSourceTimingNever: 'No completed search yet',
      searchTimeout: 'Search timed out',
      searchFailed: 'Search source failed',
      searchSourceHealth: {
        idle: 'Not run yet',
        searching: 'Searching',
        healthy: 'Last run succeeded',
        failed: 'Last run failed'
      },
      frontendLogs: 'Frontend logs',
      backendLogs: 'Backend logs',
      fullReport: 'Logs and full report',
      preview: 'Report preview',
      dataDir: 'Data folder',
      pluginDir: 'Plugin folder',
      logDir: 'Log folder',
      visible: 'Visible',
      hidden: 'Hidden',
      searchLogs: 'Search current logs…',
      empty: 'No records',
      noMatches: 'No matching log lines',
      copied: 'Copied to clipboard',
      copyFailed: 'Could not copy the diagnostic report',
      refreshFailed: 'Refresh failed. Available results are still shown.',
      openLogsFailed: 'Could not open the log folder'
    },
    attachment: {
      menu: 'Editor & Attachments',
      title: 'Editor & Attachment Settings',
      description:
        'Configure editor display, storage location, and filename format for note image attachments',
      pathTemplate: 'Attachment Path Template',
      pathTemplatePlaceholder: 'assets/${noteFileName}/',
      pathTemplateHint: 'Supported variables: ${noteFileName} (note filename)',
      filenameFormat: 'Filename Format',
      filenameFormatHint: 'Choose the filename generation rule for images',
      defaultImageScale: 'Default Image Scale',
      defaultImageScaleHint:
        'Scale new images relative to their natural size while keeping them inside the editor',
      responsiveImages: 'Fit Images to Editor',
      responsiveImagesHint:
        'Shrink images proportionally in narrow windows and restore the chosen scale when space returns',
      showImagePath: 'Show Image Attachment Path',
      showImagePathHint:
        'Show a clickable relative attachment path above each image',
      imageScale: 'Image Scale',
      customImageScale: 'Custom Scale…',
      imageScaleRange: 'Enter a whole-number percentage from 25 to 200',
      applyToAllImages: 'Apply to All Images in This Note',
      dragImageScale: 'Drag to resize the image',
      currentImage: 'Current Image',
      allImages: 'All {count} Images',
      allImagesShort: 'All Images',
      openImageLocation: 'Show in Folder',
      openImageInBrowser: 'Open in External Browser',
      downloadImage: 'Download to Local Attachments',
      imageDownloaded: 'Image saved to note attachments',
      imageDownloadFailed: 'Could not download or save the image',
      imageDownloadCancelled:
        'The note or image changed. Image save cancelled.',
      imageDownloadedWithoutLink:
        'Image saved. The note or image changed before the link could be replaced.',
      openImageLocationFailed:
        'Unable to show the image in its folder. Make sure the file still exists.',
      deleteImage: 'Delete Image',
      formatObsidian: 'Classic Style (Pasted image 20240228010203)',
      formatSimple: 'Simple Format (image-20240228-010203)',
      formatUuid: 'UUID (a1b2c3d4-e5f6)',
      pathPreview: 'Path Preview',
      pathPreviewHint: 'Example path with current configuration',
      exampleNoteName: 'Example Note',
      configSaved: 'Configuration saved',
      configSaveFailed: 'Failed to save configuration',
      syncingMessage: 'Syncing attachments: {oldTitle} → {newTitle}',
      syncSuccessMessage: 'Attachments synced, image paths updated',
      syncErrorMessage: 'Failed to sync attachments, but note was saved',
      cleanupSuccessMessage: 'Attachments cleaned up',
      categoryCleanupSuccessMessage: 'Cleaned up attachments for {count} notes',
      unusedCleanupSuccessMessage: 'Cleaned up {count} unused images'
    },
    gitSync: {
      menu: 'Git Sync',
      title: 'Git Sync Settings',
      enabled: 'Enable Git Sync',
      enabledDesc: 'Sync notes to GitHub repository',
      enabledSuccess: 'Git sync enabled',
      disabledSuccess: 'Git sync disabled',
      configureBeforeEnable:
        'Complete your Git username, email, and remote repository in Personal Center first.',
      autoDetect: 'Auto Detect Config',
      autoDetectDesc: 'Detect Git configuration from system or workspace',
      autoDetectDescWorkspace:
        'Detect Git configuration from workspace .git/config',
      detectButton: 'Detect Config',
      detectConfigFilled: 'Git config filled from workspace',
      noConfigDetectedWorkspace:
        'No Git config in workspace. Please configure in User Center',
      detectConfigTitle: 'Git Configuration Detected',
      detectConfigDesc:
        'The following Git configurations were detected. Please select which one to use:',
      localConfig: 'Local Config (Workspace)',
      globalConfig: 'Global Config (System)',
      manualConfig: 'Manual Config',
      manualConfigDesc: 'Do not use detected config, enter manually',
      recommended: 'Recommended',
      noConfigDetected: 'No Git configuration detected',
      detectFailed: 'Failed to detect Git configuration',
      localConfigApplied: 'Local Git config applied',
      globalConfigApplied: 'Global Git config applied',
      userName: 'Git Username',
      userNameDesc: 'Username for Git commits',
      userNamePlaceholder: 'Enter Git username',
      userEmail: 'Git Email',
      userEmailDesc: 'Email address for Git commits',
      userEmailPlaceholder: 'Enter Git email',
      invalidEmail: 'Invalid email format',
      token: 'GitHub Token',
      tokenDesc: 'GitHub Personal Access Token for authentication',
      tokenPlaceholder: 'Enter GitHub Token',
      remoteUrl: 'Remote Repository URL',
      remoteUrlDesc: 'GitHub repository URL (supports HTTPS or SSH format)',
      remoteUrlPlaceholder: 'Enter remote repository URL',
      invalidUrl: 'Invalid repository URL format (supports HTTPS or SSH)',
      saveConfig: 'Save Git Configuration',
      saveConfigTitle: 'Confirm Git Configuration',
      saveConfigWarning:
        'Saving initializes a Git repository and connects it to the remote. Check the configuration to avoid data loss.',
      configSummary: 'Configuration Summary',
      backupReminder: 'Back up your data before saving.',
      confirmUnderstand: 'I understand and want to save the configuration',
      pleaseConfirm: 'Select the confirmation checkbox',
      pullNowTitle: 'Pull Data Now?',
      pullNowMessage:
        'Configuration saved. Pull the latest data from the remote repository now?',
      allFilesResolved: 'All files resolved',
      forcePushFailed: 'Force push failed',
      forcePullFailed: 'Force pull failed',
      saveConfigDesc: 'Save Git user info and remote repository config',
      pullOnStart: 'Pull on Start',
      pullOnStartDesc:
        'Automatically pull from remote repository on app launch',
      pullOnStartEnabled: 'Pull on start enabled',
      pullOnStartDisabled: 'Pull on start disabled',
      autoSync: 'Auto Sync',
      autoSyncDesc: 'Automatically push to remote after stopping editing',
      autoSyncEnabled: 'Auto sync enabled',
      autoSyncDisabled: 'Auto sync disabled',
      autoSyncDelay: 'Auto Sync Delay',
      autoSyncDelayDesc: 'Time to wait after stopping editing before auto sync',
      minutes: 'minutes',
      delaySaved: 'Delay time saved',
      manualSync: 'Manual Sync',
      manualSyncDesc: 'Manually pull or push data',
      pull: 'Pull',
      push: 'Push',
      loadFailed: 'Failed to load Git settings',
      saveFailed: 'Failed to save settings',
      fillAllFields: 'Please fill in all required fields',
      configSuccess: 'Git configured successfully',
      configFailed: 'Git configuration failed',
      pullSuccess: 'Pull successful, updated {count} files',
      alreadyUpToDate: 'Already up to date',
      pullFailed: 'Pull failed',
      pullConflicts: 'Pull successful, but conflicts exist',
      conflictError:
        'Sync failed: Local file {files} conflicts with remote version, please commit or discard local changes first',
      unresolvedConflict:
        'Sync failed: Unresolved conflict files exist, please resolve conflicts or reset repository first',
      pushSuccess: 'Push successful, synced {count} files',
      pushFailed: 'Push failed',
      contribution: {
        title: 'Contribution Activity',
        desc: 'Calculated from local Git commit history in the current workspace',
        totalLastYear: '{count} commits in the last year',
        totalYear: '{count} commits in {year}',
        loading: 'Loading contribution activity...',
        empty: 'No commit activity',
        less: 'Less',
        more: 'More',
        dayTitle: '{date}: {count} commits',
        weekdayMon: 'Mon',
        weekdayWed: 'Wed',
        weekdayFri: 'Fri'
      },
      branch: {
        title: 'Sync Branch',
        desc: 'Switch when another branch is detected.',
        mainLabel: '{branch} (main)',
        targetBranch: 'target',
        selectTitle: 'Choose Branch',
        switchAndSync: 'Switch & Sync',
        selectMessageEmpty: 'Select a branch to sync',
        selectMessage: 'Current branch: {current}; recommended: {recommended}',
        overwriteTitle: 'Untracked Files',
        useTargetFiles: 'Use Target',
        overwriteMessage:
          'The target branch will overwrite the following untracked files. Choosing “Use Target Branch Files” deletes these local files before switching to {branch}.\n\n{files}',
        switched: 'Switched to {branch}'
      },
      records: {
        title: 'Git Records',
        desc: 'Last 10 commits. Restore files.',
        refresh: 'Refresh',
        synced: 'Synced',
        pendingPush: 'Pending Push',
        loading: 'Loading records...',
        empty: 'No Git records',
        loadHint: 'Refresh to view the last 10 commits',
        restoreTitle: 'Restore File',
        restoreConfirm: 'Restore',
        restoreMessage:
          'Restore the file to the version before this record?\n\n- File: {file}\n- Record: {record}\n\nThe current file content will be overwritten and added to the pending sync list.',
        restored: 'File restored. Review pending changes before pushing.'
      },
      errorDetails: 'Details: {details}',
      conflictDetected: 'Git Conflict Detected',
      conflictFiles: 'Conflicting files:',
      untrackedFiles: 'Untracked files that will be overwritten by remote:',
      selectResolution: 'Select resolution strategy:',
      forcePush: 'Force Push (Keep Local)',
      forcePushDesc: 'Overwrite remote repository with local changes',
      forcePushWarning:
        "Warning: This will overwrite the remote repository and may cause loss of collaborators' changes",
      forcePull: 'Force Pull (Keep Remote)',
      forcePullDesc: 'Overwrite local files with remote version',
      forcePullWarning:
        'Warning: This will overwrite local files, your local changes will be lost',
      manualMerge: 'Manual Merge',
      manualMergeDesc: 'Compare files one by one and choose which to keep',
      mergeTitle: 'Merge Conflicts',
      remoteVersion: 'Remote',
      localVersion: 'Local',
      selectThisVersion: 'Select',
      incomingBadge: 'Incoming',
      currentBadge: 'Current',
      loadFileFailed: 'Failed to load',
      selectedVersion: 'Selected: {version}',
      previousFile: 'Previous',
      nextFile: 'Next',
      prev: 'Prev',
      next: 'Next',
      resolved: 'resolved',
      edited: 'Edited',
      accepted: 'Accepted',
      acceptIncoming: 'Accept Incoming',
      acceptCurrent: 'Accept Current',
      conflictFile: 'File',
      completeMerge: 'Complete Merge',
      backToConflictDialog: 'Back',
      forcePushSuccess: 'Force push successful',
      forcePullSuccess: 'Force pull successful, local files updated',
      mergeSuccess: 'Conflicts resolved, merge complete',
      mergeFailed: 'Merge failed',
      confirmForcePush: 'Confirm Force Push?',
      confirmForcePushMessage:
        'This will overwrite the remote repository and cannot be undone. Continue?',
      confirmForcePull: 'Confirm Force Pull?',
      confirmForcePullMessage:
        'This will overwrite local changes and cannot be undone. Continue?',
      conflictResolutionFailed: 'Conflict resolution failed',
      cancelConflictTitle: 'Cancel Conflict Resolution',
      cancelConflictMessage:
        'Handle conflicts later?\n\n• "Handle Later": Keep conflict state, auto sync stays paused\n• "Resume Sync": Clear conflict state, resume auto sync',
      handleLater: 'Handle Later',
      resumeSync: 'Resume Sync',
      autoSyncResumed: 'Auto sync resumed',
      // Status
      status: {
        syncing: 'Syncing...',
        synced: 'Synced',
        hasChanges: 'Pending',
        error: 'Error',
        idle: 'Idle',
        pendingFiles: 'files pending',
        lastSync: 'Last sync',
        waitingSync: 'Waiting to sync',
        ready: 'Ready',
        checking: 'Checking status…',
        unknown: 'Unknown',
        viewDetails: 'View details',
        pendingFilesTitle: 'Pending files',
        section: {
          status: 'Sync Status',
          config: 'Git Config',
          sync: 'Sync Operations'
        }
      },
      // Repository not found
      repoNotFoundTitle: 'Remote Repository Not Found',
      repoNotFoundMessage:
        'Cannot connect to remote repository "{url}" ({operation} failed).\n\nThe remote repository may have been deleted or you may not have access. Would you like to reconfigure?',
      repoNotFoundReconfig: 'Reconfigure',
      repoNotFoundIgnore: 'Ignore',
      repoNotFoundIgnored:
        'Repository not found error ignored. Please manually resolve and reconfigure.',
      // Manual merge enhancements
      acceptAllRemote: 'Accept All Remote',
      acceptAllLocal: 'Accept All Local',
      syncScrollOn: 'Sync Scroll: ON',
      syncScrollOff: 'Sync Scroll: OFF',
      lineChanged: 'This line has changes',
      // Progress related
      loadingFile: 'Loading file...',
      initEditor: 'Initializing editor...',
      mergingProgress: 'Merging ({current}/{total})...',
      mergeComplete: 'Merge complete'
    }
  },

  // Plugin Management
  plugins: {
    title: 'Plugins',
    builtinTitle: 'Official Plugin Repository',
    builtinDesc:
      'Screenshot, OCR, translation, reminders, theme, search-source, and sync features extend the snippet workflow as plugins. The main app focuses on Markdown, editing, search, and workspace basics.',
    securityNotice:
      'Before installing, review the plugin source, permissions, and resource scope. Local plugins can run declared backend commands or load local resources.',
    installLocal: 'Install Local Plugin',
    installZip: 'Install Package',
    marketplaceSearchPlaceholder: 'Search GitHub plugin marketplace',
    marketplaceRefresh: 'Refresh Marketplace',
    marketplaceRefreshed: 'Plugin marketplace refreshed',
    marketplaceRefreshFailed: 'Failed to refresh plugin marketplace',
    marketplaceEmpty: 'No matching plugins',
    marketplaceInstall: 'Install from marketplace',
    marketplaceInstallDependencies: 'Install missing dependencies',
    marketplaceUpdate: 'Update plugin',
    marketplaceInstalled: 'Installed',
    marketplaceIncluded: 'Provided',
    marketplacePlanned: 'Planned',
    marketplaceAvailable: 'Available',
    marketplaceUpdateAvailable: 'Update available',
    marketplaceDependencyMissing: 'Missing dependency',
    marketplaceIncompatible: 'App update required',
    gitSyncInstallTitle: 'Restoring data from Git?',
    gitSyncInstallDesc:
      'Install and configure Git Sync before restoring existing Git data. For everyday use, you can install the plugins below directly.',
    gitSyncInstallAction: 'Install Git Sync',
    gitSyncConfigureTitle: 'Finish Git Sync configuration',
    gitSyncConfigureDesc:
      'Go to User Center and enter the Git username, email, and remote repository URL. You can then pull or push data from Git Sync settings.',
    gitSyncConfigureAction: 'Configure in User Center',
    gitSyncInstallFirstWarning:
      'Install and configure Git Sync first. If you do not need to restore existing data, you can install other plugins later.',
    gitSyncInstallNextStep:
      'Git Sync is installed. Next, complete Git configuration in User Center.',
    gitSyncPackageUnavailable:
      'The Git Sync package is unavailable. Refresh the plugin marketplace and try again.',
    permissionNone: 'No extra permissions',
    permissionBackend: 'Backend {permission}',
    permissionCommand: 'Command {permission}',
    permissionResource: 'Local resources',
    permissionCapabilities: {
      routes: 'Page routes',
      settings: 'Settings tab',
      hotkeys: 'Hotkeys',
      search: 'Search source',
      ai: 'AI provider',
      aiContext: 'AI context source',
      titlebar: 'Titlebar action',
      tray: 'Tray item',
      windows: 'Window access'
    },
    quickTools: {
      name: 'Quick Tools',
      description:
        'Calculator, unit conversion, and live currency conversion in quick search.'
    },
    versionLabel: 'Version {version}',
    sizeLabel: 'Size {size}',
    sizeUnknown: 'Unknown',
    minAppVersion: 'Min app {version}',
    dependenciesLabel: 'Requires {dependencies}',
    optionalDependenciesLabel: 'Optional features (install on demand):',
    optionalCapabilityUnavailable:
      'Install and enable {plugin} in Settings → Plugins to use this action.',
    dependencyMissing: 'Missing dependency plugin {id}',
    dependencyIncompatible: 'Dependency plugin {plugin} requires a newer app',
    installingPlugin: 'plugin',
    installPhases: {
      queued: 'Queued',
      downloading: 'Downloading',
      downloaded: 'Downloaded',
      extracting: 'Extracting',
      installing: 'Installing',
      failed: 'Install failed',
      installed: 'Installed'
    },
    installLocationTitle: 'Plugin Install Location',
    installLocationDesc:
      'Local plugins and large resources are installed here; screenshot OCR looks for RapidOCR in the same location.',
    installLocationDefault: 'Use default plugin directory',
    chooseInstallLocation: 'Choose Folder',
    resetInstallLocation: 'Reset Default',
    selectInstallLocation: 'Select plugin install location',
    installLocationSaved: 'Plugin install location saved',
    installLocationReset: 'Plugin install location reset',
    installLocationSaveFailed: 'Failed to save plugin install location',
    selectPluginDirectory: 'Select a plugin directory containing plugin.json',
    selectPluginZip: 'Select a .zip plugin package',
    installSuccess: 'Local plugin installed',
    installFailed: 'Failed to install local plugin',
    updateSuccess: 'Plugin updated',
    updateFailed: 'Failed to update plugin',
    uninstallConfirmTitle: 'Confirm plugin uninstall',
    uninstallConfirmMessage: 'Uninstall “{plugin}”?',
    uninstallConfirmAction: 'Continue',
    uninstallDataTitle: 'Plugin data',
    uninstallDataMessage:
      'Before uninstalling “{plugin}”, choose whether to delete its related data.\n• This includes plugin settings, state data, and plugin-specific database content\n• Deleted data cannot be recovered; retained data can be reused after reinstalling',
    uninstallKeepData: 'Keep data and uninstall',
    uninstallDeleteData: 'Delete data and uninstall',
    uninstallSuccess: 'Local plugin uninstalled; user data was preserved',
    uninstallWithDataSuccess: 'Local plugin and related data deleted',
    uninstallFailed: 'Failed to uninstall local plugin',
    refresh: 'Refresh',
    refreshed: 'Plugin list refreshed',
    refreshFailed: 'Failed to refresh plugin list',
    enabled: 'Plugin enabled',
    disabled: 'Plugin disabled',
    saveFailed: 'Failed to save plugin state',
    gitSyncUnavailable: 'Git Sync plugin is not installed or enabled',
    resourceReady: 'Resource installed',
    resourceMissing:
      'Resource is not installed and will be requested when used',
    sources: {
      builtin: 'Core',
      local: 'Local'
    },
    categories: {
      capture: 'Capture',
      automation: 'Automation',
      search: 'Search',
      sync: 'Sync',
      editor: 'Editor',
      appearance: 'Appearance'
    },
    translation: {
      name: 'Translation',
      description:
        'Translate window, selection translation, screenshot translation, and offline model management.',
      resourceHint:
        'Offline translation runtime and models are loaded on demand as plugin resources.'
    },
    translationOfflineRuntime: {
      name: 'Offline Translation Runtime',
      description:
        'Local runtime resource loaded on demand by offline translation; text recognition is provided by the RapidOCR resource.'
    },
    localAi: {
      name: 'Local AI',
      description:
        'Run local GGUF models with llama.cpp for AI chat, translation, and assistance.',
      resourceHint:
        'Local AI depends on the llama.cpp runtime resource package; model files stay in the local folder selected by the user.'
    },
    localAiLlamaRuntime: {
      name: 'Local AI llama.cpp Runtime',
      description:
        'llama-server and CUDA runtime dependencies used by the Local AI plugin.'
    },
    screenshot: {
      name: 'Screenshot and OCR',
      ocrInstallHint:
        'Install RapidOCR or install and enable Local AI with a vision model in Settings → Plugins to recognize text.',
      description:
        'Screenshot annotation, color picker, pin windows, OCR, and screenshot translation.',
      resourceHint:
        'RapidOCR is a large resource and is now kept out of the core installer as an on-demand plugin resource.'
    },
    screenshotRapidocr: {
      name: 'RapidOCR Resource',
      description:
        'RapidOCR runtime, models, and local recognition files required by screenshot OCR and screenshot translation.'
    },
    screenRecorder: {
      name: 'Screen Recorder',
      description:
        'Record a custom area and export MP4 or GIF without a watermark.',
      resourceHint:
        'Screen recording export depends on FFmpeg, provided as a plugin resource or from the system installation.'
    },
    screenRecorderFfmpeg: {
      name: 'Screen Recorder FFmpeg Resource',
      description:
        'FFmpeg executable resource required by custom screen recording MP4 and GIF export.'
    },
    todo: {
      name: 'Reminders',
      description:
        'Todo cards, timed reminders, and system notification windows.'
    },
    systemTheme: {
      name: 'System Theme',
      description:
        'Auto dark mode, sunrise/sunset scheduling, and system theme hotkey toggling.'
    },
    wallpaperSwitcher: {
      name: 'Wallpaper Switcher',
      description:
        'Windows desktop wallpaper switching, local folder rotation, and Wallspic / Wallhaven online wallpapers.'
    },
    localLauncher: {
      name: 'Apps and Bookmarks Launcher',
      description:
        'Local app and browser bookmark management, plus quick-launch search results.'
    },
    desktopFiles: {
      name: 'Desktop File Search',
      description: 'Index desktop files and show file results in global search.'
    },
    searchEngines: {
      name: 'Search Engines',
      description:
        'Custom search engines, keyword search, and default web search entries.'
    },
    gitSync: {
      name: 'Git Sync',
      description:
        'Workspace Git initialization, pull, push, auto sync, and conflict handling.'
    },
    attachments: {
      name: 'Attachments',
      description:
        'Image attachment path templates, naming rules, and cleanup tools.'
    },
    helloLocal: {
      name: 'Hello Local Plugin',
      description:
        'Example plugin package used to validate marketplace download and installation.'
    }
  },

  // Language Options
  languages: {
    'zh-CN': '简体中文',
    'en-US': 'English'
  },

  // Sidebar Navigation
  nav: {
    quickAccess: 'Quick access',
    quickActions: 'Quick Actions',
    workbench: 'Workbench',
    workspace: 'Workspace',
    launcher: 'Launcher',
    webSearch: 'Web Search',
    todo: 'Todo',
    aiChat: 'AI Chat',
    allSnippets: 'All Snippets',
    uncategorized: 'Uncategorized',
    recentlyDeleted: 'Recently Deleted',
    recentDocuments: 'Recent Documents',
    newNote: 'New Note',
    resizeSidebar: 'Drag to resize the sidebar; double-click to reset',
    restore: 'Restore',
    restoreConflict: 'A file already exists at the original location',
    deletedEmpty: 'No recently deleted items',
    loadingTrash: 'Loading recently deleted items…',
    restoreNamed: 'Restore “{name}”',
    trashDeleteNow: 'Delete now',
    trashDeleteNamed: 'Delete “{name}” now',
    trashDeleteTitle: 'Delete permanently',
    trashDeleteConfirm:
      'Permanently delete “{name}”? This action cannot be undone.',
    trashRetention: 'Items are kept for 30 days, then permanently deleted.',
    trashCount: '{count} item | {count} items',
    trashDaysRemaining:
      'Permanently deleted in {days} day | Permanently deleted in {days} days',
    trashExpired: 'Retention ended, awaiting cleanup',
    trashUnknownExpiration: 'Retention deadline not set',
    trashExpiresAt: 'Permanently deleted on {date}',
    trashDeletedAt: 'Deleted {date}',
    trashUnknownDate: 'Unknown date',
    trashOriginalPath: 'Original location: {path}',
    trashPreview: 'Deleted content preview',
    trashReadOnly: 'Read-only preview',
    trashLoadingPreview: 'Loading preview…',
    noFolders: 'No folders'
  },

  // Shortcut Settings
  shortcut: {
    title: 'Shortcut Settings',
    searchHotkey: 'Search Bar Hotkey:',
    searchHotkeyDesc: 'Set hotkey to open search bar',
    configHotkey: 'Main Window Hotkey:',
    configHotkeyDesc: 'Set hotkey to open main window',
    translateHotkey: 'Translate Window Hotkey:',
    translateHotkeyDesc: 'Set hotkey to open translate window',
    selectionTranslateHotkey: 'Selection Translate Hotkey:',
    selectionTranslateHotkeyDesc: 'Set hotkey for selection translation',
    selection_translate_replaceHotkey:
      'Translate and Replace (Chinese to English):',
    selection_translate_replaceHotkeyDesc:
      'Replace selected Chinese text with English using the default engine. The offline model only supports English to Chinese. Some editors use the clipboard.',
    selection_translate_replace_zhHotkey:
      'Translate and Replace (English to Chinese):',
    selection_translate_replace_zhHotkeyDesc:
      'Replace selected English text with Chinese using the default engine. Some editors use the clipboard.',
    screenshotHotkey: 'Screenshot Hotkey:',
    screenshotHotkeyDesc: 'Set hotkey for screenshot',
    screenRecorderHotkey: 'Screen Recorder Hotkey:',
    screenRecorderHotkeyDesc: 'Set hotkey for custom area recording',
    darkModeHotkey: 'Theme Toggle Hotkey:',
    darkModeHotkeyDesc: 'Set hotkey to toggle system theme',
    wallpaperSwitcherHotkey: 'Wallpaper Switcher Hotkey:',
    wallpaperSwitcherHotkeyDesc: 'Set hotkey to open the wallpaper switcher',
    local_ai_chatHotkey: 'AI Chat Hotkey:',
    local_ai_chatHotkeyDesc: 'Set a hotkey to open AI Chat with a new chat',
    pluginHotkeyDesc: 'Set hotkey for the {plugin} plugin',
    register: 'Register',
    pressToSet: 'Press keys to set hotkey',
    registerSuccess: 'Hotkey registered',
    registerFailed: 'Hotkey registration failed',
    needMainKey: 'Hotkey must include a main key (e.g., A, 1, F1, Space)'
  },

  // Data Management
  dataManager: {
    backupTitle: 'Full backup and isolated recovery',
    backupDesc:
      'Includes workspace files, category metadata, core database, application preferences and plugin user state. Plugin packages, models and indexes in the application data directory are excluded. Custom resource directories inside the workspace are retained. External attachment folders are not followed; copy those separately.',
    backupHint:
      'Save your edits and pause sync before exporting. A changed source causes a retryable error. Backups are unencrypted and may contain private data. To recover, select the backup first, then a parent outside the backup and current data directories. A new recovery subdirectory is created; current data stays in place.',
    exportBackup: 'Export full backup',
    restoreBackup: 'Restore to new directory',
    backupParent: 'Select a parent directory for the new backup',
    backupSource: '1/2 Select a backup directory containing manifest.json',
    recoveryParent: '2/2 Select a recovery parent outside the backup directory',
    backupDestinationOverlap:
      'Destination "{destination}" overlaps protected directory "{protectedPath}". Select a parent outside the backup, current workspace and application data directories.',
    backupDestinationSeparate:
      'The recovery destination cannot be inside the backup, current workspace or application data directories. Start again: select the backup, then a parent outside those directories. A new recovery subdirectory will be created.',
    backupSuccess: 'Backup created and verified',
    backupFailed: 'Backup failed; you can retry',
    recoverySuccess:
      'Recovered to an isolated directory; current data is still active',
    recoveryFailed: 'Recovery failed; you can retry',
    backupDirectory: 'Backup directory',
    backupDirectoryDesc: 'Keep the entire directory, including manifest.json.',
    recoveryDirectory: 'Recovered data',
    recoveryDesc:
      'Workspace and app data are isolated here. Sync, plugins and external path settings start disabled.',
    recoveryFiles: 'Manual recovery files',
    recoveryFilesDesc:
      'Original settings, deleted notes and raw frontend state (including editor drafts) are preserved for manual recovery. They are never applied automatically to other workspaces.',
    activateRecovery: 'Use recovered data and restart',
    activateRecoveryConfirm:
      'Switch the application startup path to this recovered app data and restart now? Save your current edits first. Existing data stays in its original location. Plugins must be reinstalled and enabled manually; sync and external path settings must be reviewed again.',
    title: 'Data & Storage',
    locationsTitle: 'Storage Locations',
    locationsDesc:
      'Click a path to open it in File Explorer. Content and local state are stored separately.',
    workspaceDir: 'Markdown Workspace:',
    workspaceDirDesc:
      'Stores snippets, notes, and attachments. Click the path to open it in File Explorer.',
    workspaceNotSet: 'Workspace not set',
    changeWorkspace: 'Choose',
    workspaceSuccess: 'Workspace set successfully',
    workspaceFailed: 'Failed to set workspace',
    snippetDir: 'App Data Directory:',
    snippetDirDesc:
      'Stores local config, indexes, and plugin data. Click the path to open it in File Explorer.',
    changePath: 'Change',
    pluginDir: 'Plugin Installation Directory:',
    pluginDirDesc:
      'Stores installed plugin packages. Change this location from Plugin Management.',
    logDir: 'Application Log Directory:',
    logDirDesc:
      'Stores diagnostic logs and does not contain Markdown workspace content.',
    openDirectory: 'Open in File Explorer',
    openDirectoryFailed: 'Failed to open directory',
    indexTitle: 'Index Maintenance',
    indexDesc:
      'Rebuilds only derived search data without deleting workspace content, settings, or usage history.',
    backgroundTaskHint:
      'A background task is running. Wait for it to finish before clearing or rebuilding again.',
    localIndex: 'Local Source Indexes',
    localIndexDesc:
      'Rebuild app, browser bookmark, or desktop-file indexes. The app restarts after submission.',
    localIndexSelect: 'Select the local source indexes to rebuild:',
    manageIndex: 'Select and Rebuild',
    rebuildIndex: 'Rebuild Index',
    indexAll: 'All local source indexes',
    indexApps: 'App index',
    indexBookmarks: 'Browser bookmark index',
    indexDesktopFiles: 'Desktop file index',
    indexAppsSuccess: 'App index rebuild submitted. The app will restart.',
    indexBookmarksSuccess:
      'Bookmark index rebuild submitted. The app will restart.',
    indexDesktopFilesSuccess:
      'Desktop-file index rebuild submitted. The app will restart.',
    indexAllSuccess:
      'Local source index rebuild submitted. The app will restart.',
    indexFailed: 'Failed to rebuild local source indexes',
    markdownIndex: 'Markdown Search Index',
    markdownIndexDesc:
      'Rebuild the in-memory snippet and note search index from the current workspace.',
    markdownIndexSuccess: 'Markdown search index rebuilt',
    markdownIndexFailed: 'Failed to rebuild the Markdown search index',
    cleanupTitle: 'History & Cache',
    cleanupDesc:
      'Each action affects only the named data scope and never cascades into user content.',
    clearAction: 'Clear',
    searchHistory: 'Search Usage History',
    searchHistoryDesc:
      'Clear ranking history by source without deleting indexes, icons, apps, or files.',
    searchHistorySelect: 'Select the history scope to clear:',
    historyAll: 'All usage history',
    historyApps: 'App usage history',
    historyBookmarks: 'Bookmark usage history',
    historyDesktopFiles: 'Desktop file usage history',
    historyMarkdown: 'Snippet and note usage history',
    searchHistorySuccess: 'Cleared {count} usage history records',
    searchHistoryFailed: 'Failed to clear usage history',
    iconCache: 'Icon Cache',
    iconCacheDesc:
      'Deletes only rebuildable icons while preserving source indexes, usage history, and user data.',
    iconCacheConfirm:
      'Icons will be re-extracted in the background from Windows Shell and local browser caches.',
    iconCacheSuccess: 'Icon cache cleared and is rebuilding in the background',
    iconCacheFailed: 'Failed to clear icon cache',
    wallpaperCache: 'Wallpaper Cache',
    wallpaperCacheDesc:
      'Currently uses {size}; the active wallpaper and fixed image are preserved.',
    wallpaperCacheConfirm: 'Clear unused downloaded wallpapers?',
    wallpaperCacheSuccess: 'Wallpaper cache cleared',
    wallpaperCacheFailed: 'Failed to clear wallpaper cache',
    sizeUnknown: 'Loading',
    pathWarning:
      'Changing the app data directory will migrate local config, indexes, and plugin data, then restart the app. Continue?',
    pathSuccess: 'App data directory changed. The app will restart.',
    pathFailed: 'Failed to change app data directory',
    warning: 'Warning'
  },

  // Local Apps/Bookmarks
  local: {
    launcherSettings: 'Launcher settings',
    discovery: 'App discovery',
    showAuxiliary: 'Show auxiliary tools and execution aliases',
    auxiliaryHint:
      'Internal helpers and command aliases are hidden by default. Manually added apps are retained.',
    scanRoots: 'Additional scan directories',
    scanRootsHint:
      'One absolute directory per line, up to 10 directories; depth limited to 4.',
    rescan: 'Rescan',
    rescanStarted: 'Rescan started',
    rescanComplete: 'Scan complete',
    rescanPartial: 'Scan partially complete',
    rescanFailed: 'Scan failed',
    rescanCounts: '{apps} apps and {bookmarks} bookmarks currently available',
    rescanRetry: 'Rescan',
    rescanRunning: 'Scanning…',
    rescanSaveHint:
      'Rescanning saves the current settings first. Invalid settings prevent the scan from starting.',
    rescanPartialHint:
      'Some sources were not updated. Their previous index is retained; you can retry the scan.',
    rescanNotificationFailed:
      'The system notification could not be delivered. The scan result is retained here.',
    rescanPhases: 'Phase {current}/{total}',
    settingsSaved: 'Launcher settings saved',
    hiddenItems: 'Hidden items',
    hiddenHint:
      'Hide only in the launcher. Original apps and browser bookmarks are retained. Hidden items stay hidden after rescanning and can be restored in settings.',
    restore: 'Restore',
    noHiddenItems: 'No hidden items',
    hide: 'Hide from launcher',
    hideConfirm: 'Choose how to handle “{name}”:',
    removeTitle: 'Remove item',
    hiddenSuccess: 'Hidden from launcher',
    deleteAppRecordConfirm: 'Delete the indexed record for “{name}”?',
    deleteAppRecordSuccess: 'App index entry deleted',
    deleteAppRecordHint:
      'Removes the launcher record without uninstalling or hiding the app. A later rescan can discover it again.',
    continue: 'Continue',
    deleteBrowserBookmark: 'Delete original browser bookmark…',
    browserDeleteHint:
      'Select the sources to delete. Fully exit the corresponding browsers, including background processes. Confirmation backs up and verifies the original files, then deletes selected local bookmarks. Unselected sources are retained.',
    confirmBrowserDelete: 'Delete selected original bookmarks',
    browserDeleteSuccess:
      'Deleted {count} original bookmark sources. Original files backed up.',
    browserDeleteSyncHint:
      'Synced bookmarks receive a pending deletion. When the browser next starts and completes account sync, the deletion may reach the cloud and other devices. Success here confirms the local write only.',
    bookmarkBackupHint:
      'Backups: %LOCALAPPDATA%\\SnippetsCode\\BookmarkBackups. Browser status updates automatically.',
    recheckBrowser: 'Recheck',
    allBrowsers: 'All browsers',
    sourceCount: '{count} sources',
    sourceDetails: 'Bookmark source details',
    apps: 'Local Apps',
    bookmarks: 'Bookmarks',
    total: 'Total',
    items: 'items',
    showing: 'Showing',
    search: 'Search...',
    edit: 'Edit',
    done: 'Done',
    add: 'Add',
    delete: 'Delete',
    noData: 'No {type} data',
    noMatch: 'No matching results',
    addItem: 'Add {type}',
    usedTimes: 'Used {count} times',
    loadFailed: 'Failed to load {type}',
    openFailed: 'Failed to open {type}',
    updateSuccess: '{type} updated',
    addSuccess: '{type} added',
    deleteSuccess: '{type} deleted',
    deleteFailed: 'Delete failed',
    operationFailed: 'Operation failed',
    deleteConfirm: 'Delete "{name}"?',
    deleteTitle: 'Confirm Delete',
    firstIndexingHint:
      'Preparing local apps and browser bookmarks. Other features remain available.',
    backgroundIndexingHint:
      'Data is updating in the background. You can keep browsing this list.'
  },

  // Edit Dialog
  editDialog: {
    editApp: 'Edit App',
    editBookmark: 'Edit Bookmark',
    addApp: 'Add App',
    addBookmark: 'Add Bookmark',
    name: 'Name',
    namePlaceholder: 'Enter {type} name',
    path: 'Path',
    url: 'URL',
    pathPlaceholder: 'Enter app path',
    urlPlaceholder: 'Enter bookmark URL',
    icon: 'Icon',
    noIcon: 'No icon',
    extractIcon: 'Extract Icon',
    fetchIcon: 'Fetch Website Icon',
    extractSuccess: 'Icon extracted',
    extractFailed: 'Extract failed',
    fetchSuccess: 'Icon fetched',
    fetchFailed: 'Fetch failed',
    noIconFound: 'No icon found',
    selectFile: 'Failed to select file',
    enterPathFirst: 'Enter app path first',
    enterUrlFirst: 'Enter URL first',
    executableFiles: 'Executable Files',
    nameRequired: 'Name is required',
    nameLength: 'Name must be 1-100 characters',
    pathRequired: 'Path is required',
    urlRequired: 'URL is required',
    iconSourceAuto: 'Auto',
    iconSourceAutoDesc: 'Try multiple icon sources automatically (Recommended)',
    iconSourceGoogleDesc: 'Use Google service (High quality)',
    iconSourceYandexDesc: 'Use Yandex service (Wide coverage)',
    iconSourceWebsite: 'Website Direct',
    iconSourceWebsiteDesc: 'Fetch icon directly from website'
  },

  // Dialogs
  dialog: {
    updateBacklinks: {
      title: 'Update Backlinks',
      message:
        'Title changed from "{oldTitle}" to "{newTitle}". Found {count} fragment(s) referencing the old title. Update these references?',
      affectedFragments: 'Affected fragments:',
      occurrences: 'reference(s)',
      updating: 'Updating',
      successCount: 'Successfully updated {count} fragment(s)',
      failureCount: 'Failed {count}',
      confirm: 'Update References'
    }
  },

  // Alarms/Reminders
  alarm: {
    noAlarms: 'No reminders set',
    noAlarmsDesc:
      'Schedule important tasks with daily, weekly or date-specific reminders.',
    addAlarm: 'Add Reminder',
    editAlarm: 'Edit Reminder',
    title: 'Reminder Title',
    alarmType: 'Reminder Type',
    daily: 'Daily',
    weekly: 'Weekly',
    specificDate: 'Specific Date',
    repeatReminder: 'Repeat',
    pauseTime: 'Snooze Time',
    titlePlaceholder: 'For example: Take a break or join a meeting',
    timeLabel: 'Time',
    weekdayPrompt: 'Choose reminder days',
    scheduleHint:
      'Uses local time. Snooze sets the delay offered when the reminder arrives.',
    completedEditHint:
      'This schedule has ended. Choose future dates, then enable the card after saving.',
    sound: 'Sound',
    previewSound: 'Preview reminder chime',
    soundUnavailable:
      'Sound settings or playback failed. Please retry shortly.',
    filterLabel: 'Filter reminder status',
    showAll: 'All',
    active: 'Active',
    enabled: 'Enable reminder',
    completed: 'Finished',
    completedDates: 'Date-specific schedule has ended',
    reschedule: 'Edit reminder schedule',
    noMatchingReminders: 'No reminders with this status',
    saveSuccess: 'Reminder saved',
    deleteFailed: 'Delete failed',
    toggleFailed: 'Failed to change reminder status',
    loadFailed: 'Failed to load reminders. Please retry.',
    retry: 'Retry',
    paused: 'Paused',
    expired: 'Expired',
    due: 'Reminder is due',
    daysLeft: 'In {count} days',
    hoursLeft: 'In {count} hours',
    minutesLeft: 'In {count} minutes',
    snoozeFailed: 'Failed to snooze. Please retry.',
    selectDates: 'Select dates',
    dailyRepeat: 'Daily repeat',
    totalDates: '{count} dates',
    notSet: 'Not set',
    minutes: 'minutes',
    saveFailed: 'Save failed',
    titleRequired: 'Title is required',
    defaultTitle: 'Reminder',
    hourError: 'Invalid hour (0-23)',
    minuteError: 'Invalid minute (0-59)',
    weekdayRequired: 'Select at least one day',
    dateRequired: 'Select a date',
    dateExpired: 'Date {date} cannot be in the past',
    weekdays: {
      mon: 'Mon',
      tue: 'Tue',
      wed: 'Wed',
      thu: 'Thu',
      fri: 'Fri',
      sat: 'Sat',
      sun: 'Sun'
    },
    deleteConfirm: 'Delete reminder "{name}"?',
    deleteSuccess: 'Reminder deleted'
  },

  // Category/Snippets
  category: {
    saveConflict:
      'The file changed on disk. Autosave is paused and your draft is retained. Save a copy or reload the disk version.',
    draftRecovered:
      'An unsaved local draft was recovered. Review it before saving; disk changes will block overwriting.',
    saveRetryHint:
      'Save failed. Autosave is paused. Retry, save a copy, or reload from disk.',
    draftStorageFailed:
      'The recovery draft could not be stored. Save or make a copy now; closing may lose unsaved changes.',
    saveDraftCopy: 'Save draft copy',
    reloadDisk: 'Reload from disk',
    reloadDiskConfirm:
      'Discard this draft and load the disk version? The local recovery draft will be deleted.',
    recoveredTitle: 'Recovered draft',
    copySavedNewerDraft:
      'A copy was saved. Edits made during saving remain in the current draft.',
    backToFolders: 'Back to folders',
    newFolder: 'New Folder',
    collapseFolders: 'Collapse all folders',
    expandFolders: 'Expand all folders',
    orderFailed: 'Could not save folder order',
    delete: 'Delete',
    noContent: 'No snippets',
    folders: 'Folders',
    ascending: 'Ascending',
    descending: 'Descending',
    saveSuccess: 'Saved successfully',
    saveFailed: 'Save failed, please retry',
    loadFailed: 'Failed to load content, please retry',
    missingFileRemoved:
      'Note file no longer exists and was removed from the list',
    loadingEditor: 'Loading editor...',
    retry: 'Retry',
    deleteConfirm:
      'Delete folder "{name}"? Notes and snippets inside will move to Recently Deleted.',
    deleteSuccess: 'Folder deleted',
    deleteFailed: 'Delete failed',
    convertToNote: 'Convert to Note',
    convertToCode: 'Convert to Snippet',
    convertConfirmTitle: 'Confirm Type Conversion',
    convertToNoteConfirm:
      'Converting code snippet to note will wrap the code in a code block. Continue?',
    convertToCodeConfirm:
      'Converting a note to a snippet will lose all formatting and keep only plain text. Continue?',
    convertSuccess: 'Type conversion successful',
    convertFailed: 'Type conversion failed',
    unsavedChanges: 'You have unsaved changes. Do you want to save them?',
    discardChanges: 'Discard Changes',
    createNoteConfirm: 'Note "{name}" not found. Create a new note?',
    emptyName: 'Category name cannot be empty',
    invalidNameChars: "Category name cannot contain \\ / : * ? \" < > {'|'}",
    duplicateName: 'Category name already exists',
    createSuccess: 'Category created successfully',
    createFailed: 'Failed to create category'
  },

  codeBlock: {
    plainText: 'Plain Text',
    editLanguageTitle: 'Edit code language',
    editLanguageMessage:
      'Enter language (e.g. ts, vue, flutter, bash), leave empty for auto detection',
    editLanguagePlaceholder: 'e.g. ts / vue / flutter / bash',
    invalidLanguage: 'Language only allows letters, numbers, #, +, ., _, -'
  },

  // Content Editing
  content: {
    stickyHeadingHint: 'Current section: {heading}',
    handleLinkFailed: 'Failed to handle link',
    createNoteFailed: 'Failed to create note',
    aiAssistant: 'AI Assistant',
    lastModified: 'Last modified',
    copyNoteLink: 'Copy note link',
    copyTitle: 'Copy title',
    copyContent: 'Copy content',
    copySuccess: 'Copied to clipboard',
    copyFailed: 'Failed to copy',
    openWith: 'Open with',
    openWithFailed: 'Could not open the app chooser'
  },

  aiAssist: {
    title: 'AI assistance',
    description:
      'Use local AI to work on this {type}. Review the result before applying it.',
    type: { code: 'code snippet', note: 'note' },
    questionPlaceholder:
      'Ask a question. AI will search your knowledge base for relevant snippets…',
    references: 'Sources:',
    actionsLabel: 'AI assistance actions',
    resultTitle: 'Generated result',
    generating: 'Generating…',
    askEmpty: 'Enter a question, then select Knowledge base Q&A.',
    defaultEmpty:
      'Choose an action to begin. AI will only read the current content.',
    copyResult: 'Copy result',
    continue: 'Continue generating',
    regenerate: 'Regenerate',
    searching: 'Searching…',
    ask: 'Ask',
    selectionRewrite: 'Rewrite selection with AI',
    actions: {
      summarize: {
        label: 'Summarize',
        description: 'Extract key points and conclusions'
      },
      rewrite: { label: 'Rewrite', description: 'Preserve Markdown structure' },
      title: {
        label: 'Generate title',
        description: 'Suggest a clear, concise title'
      },
      tags: { label: 'Extract tags', description: 'Suggest searchable tags' },
      search: {
        label: 'Search queries',
        description: 'Generate ready-to-use queries'
      },
      ask: {
        label: 'Knowledge base Q&A',
        description: 'Answer using existing snippets'
      },
      explainCode: {
        label: 'Explain code',
        description: 'Explain logic, inputs, and risks'
      }
    },
    apply: {
      title: 'Apply title',
      tags: 'Apply tags',
      search: 'Copy queries',
      ask: 'Copy answer',
      selection: 'Replace selection',
      content: 'Replace current content'
    },
    errors: {
      askRequired: 'Enter a question first.',
      emptyContent:
        'The current content is empty. Add some content before using AI assistance.',
      truncatedContent:
        'The content is long. Only its beginning and end were sent to fit the local model context.',
      repeatedResponse:
        'The model repeated its previous response, so nothing was appended. Select Regenerate to try again.',
      requestFailed:
        'Local AI request failed: {message}. Make sure the Local AI plugin is enabled and a model is configured.',
      noTags: 'No usable tags were found. Try generating again.'
    },
    prompt: {
      omittedMiddle: 'Middle omitted because the content is too long',
      summarize:
        'Summarize the content in concise Markdown. Preserve key facts, action items, and conclusions. Do not invent information. Do not add a title, summary label, or introduction; start with the first point or paragraph.',
      rewrite:
        'Rewrite the content for clarity and natural phrasing. Preserve the original Markdown heading levels, lists, links, code blocks, and meaning. Output only the complete rewritten content, without an extra title or introduction.',
      title:
        'Generate an accurate, concise title from the content. Output only the title, without quotes, numbering, or explanation.',
      tags: 'Extract 3 to 8 distinctive search tags. Output only comma-separated tags, without # symbols, explanations, or duplicates.',
      explainCode:
        'Explain what this code does, its key flow, inputs and outputs, edge cases, and potential risks. Use concise Markdown sections. Do not invent behavior absent from the code.',
      search:
        'Generate 3 queries ready for full-text or web search, one per line. Use specific keywords covering the topic, technical terms, and likely issues. Do not add explanations.',
      ragContext:
        'The following snippets were retrieved from the knowledge base. Use them to answer the question. If they do not contain relevant information, say so.',
      ragSnippet: '### {title} ({category})\n{content}',
      ragWithContext:
        'You are the Snippets Code knowledge base assistant. Answer in the same language as the user content.',
      ragWithoutContext:
        'You are the Snippets Code knowledge base assistant. Answer in the same language as the user content. If the knowledge base has no relevant information, answer from general knowledge and clearly state that the answer is not from the knowledge base.',
      ragTruncated:
        '(Note: Some search results were truncated due to length limits.)',
      metadata: 'Title: {title}\nExisting tags: {tags}',
      system:
        'You are the Snippets Code local writing and coding assistant. Answer in the same language as the user content and follow the requested output format.',
      continue:
        'The previous response stopped at its final character below. Output only the new text that follows it. Do not begin with an acknowledgment, title, or introduction, and never repeat existing sentences.\n\n--- End of previous response ---\n{context}\n--- Context end ---',
      source:
        'Title: {title}\nExisting tags: {tags}\nContent type: {type}\n\n--- Content begins ---\n{content}\n--- Content ends ---',
      untitled: 'Untitled',
      uncategorized: 'Uncategorized',
      none: 'None'
    }
  },

  // Advanced Search
  search: {
    globalPlaceholder: 'Search features, settings, notes and plugin content…',
    developerWorkbench: 'Developer workbench',
    openConfig: 'Open configuration',
    functionLocation: 'Feature · Open page',
    settingsLocation: 'Settings · Open settings page',
    accountLocation: 'Settings and account · Profile',
    newChatDescription: 'Feature · Start an empty conversation',
    askAiShort: 'Ask AI',
    loadingSources: 'Searching…',
    partialResults: 'Some sources are slow. Available results are shown.',
    chatNavigationQueued:
      'The selected conversation will open after the current reply finishes.',
    conversationMissing: 'This conversation was deleted. Search again.',
    filterByDate: 'Filter by Date',
    createdDate: 'Created Date',
    updatedDate: 'Updated Date',
    startDate: 'Start Date',
    endDate: 'End Date',
    today: 'Today',
    thisWeek: 'This Week',
    thisMonth: 'This Month',
    customRange: 'Custom Range',
    clearFilters: 'Clear Filters',
    activeFilters: 'Active Filters',
    noResults: 'No Results',
    suggestRelax: 'Try relaxing filter conditions',
    askAi: 'Ask in AI Chat',
    providerDegraded:
      'Some search sources were slow, showing available results first: {sources}',
    deepSearch: 'Deep Search',
    deepSearchOn:
      'Deep search on: matching titles, content, notes, paths, and tags',
    deepSearchOff: 'Deep search off: matching titles only',
    sortBy: 'Sort By',
    defaultSort: 'Default Sort',
    sortByCreated: 'Created Time',
    sortByUpdated: 'Updated Time',
    sortByTitle: 'Title',
    ascending: 'Ascending',
    descending: 'Descending',
    createdDesc: 'Created (Descending)',
    createdAsc: 'Created (Ascending)',
    updatedDesc: 'Updated (Descending)',
    updatedAsc: 'Updated (Ascending)'
  },

  // Search Engine Settings
  retrieve: {
    title: 'Browser Search Settings',
    resetDefault: 'Reset to default search engines',
    addNew: 'Add new search engine',
    noEngines: 'No search engine configured',
    name: 'Name',
    keyword: 'Shortcut Keyword',
    urlTemplate: 'URL Template',
    urlFormat: 'URL format (use "%s" for search term)',
    urlFormatTip:
      'Use %s as a placeholder in the URL template. It will be replaced with the search term.',
    icon: 'Search engine icon',
    iconColumn: 'Icon',
    default: 'Default',
    off: 'Off',
    defaultConfig: 'Default Config',
    preset: 'Preset',
    operation: 'Actions',
    deleteEngine: 'Delete search engine',
    invalidConfig: 'Invalid search engine config, please complete the info',
    configUpdated: 'Search engine config updated',
    resetSuccess: 'Reset to default search engines',
    resetFailed: 'Failed to reset search engines',
    loadFailed: 'Failed to load search engine config',
    updateFailed: 'Failed to update search engine config',
    addSuccess: 'New search engine added, please complete info',
    deleteSuccess: 'Search engine deleted',
    deleteConfirm: 'Delete search engine "{name}"?',
    defaultUpdated: 'Default search engine updated'
  },

  // Theme Toggle
  darkMode: {
    title: 'System Theme',
    // Theme Mode (4 options)
    themeMode: 'Theme Mode',
    systemMode: 'System',
    systemModeDesc: 'Follow Windows system theme',
    lightMode: 'Light',
    lightModeDesc: 'Always use light theme',
    darkMode: 'Dark',
    darkModeDesc: 'Always use dark theme',
    scheduleMode: 'Schedule',
    scheduleModeDesc: 'Auto-switch by time',
    // Current Status
    currentTheme: 'Current system theme:',
    darkTheme: 'Dark Mode',
    lightTheme: 'Light Mode',
    schedulerStatus: 'Scheduler status:',
    running: 'Running',
    stopped: 'Stopped',
    manualToggle: 'Toggle Theme Manually',
    // Schedule Type
    scheduleType: 'Schedule Type',
    sunBased: 'Sunrise/Sunset',
    sunBasedDesc: 'Auto-calculate based on your location',
    customSchedule: 'Custom Time',
    customScheduleDesc: 'Set custom switch times',
    // Location Info
    locationInfo: 'Location Info',
    gettingLocation: 'Getting location...',
    location: 'Location:',
    timezone: 'Timezone:',
    coordinates: 'Coordinates:',
    refreshLocation: 'Refresh Location',
    refreshing: 'Refreshing...',
    // Sunrise/Sunset
    sunTimes: 'Sunrise & Sunset Times',
    sunrise: 'Sunrise',
    sunset: 'Sunset',
    currentPeriod: 'Current period:',
    daytime: 'Daytime (Light Mode)',
    nighttime: 'Nighttime (Dark Mode)',
    // Custom Time
    customTime: 'Custom Time',
    lightModeStart: 'Light mode start time',
    darkModeStart: 'Dark mode start time',
    // Messages
    loadConfigFailed: 'Failed to load config',
    saveConfigFailed: 'Failed to save config',
    getLocationFailed: 'Failed to get location',
    toggleFailed: 'Failed to toggle theme',
    switchedTo: 'Switched to {theme} mode',
    autoRestoreNote: '. Schedule will resume at next scheduled time',
    sunCalcTitle: 'Calculation',
    sunCalcSource: 'Source',
    sunCalcCoordinates: 'Coordinates',
    sunCalcTimezoneOffset: 'TZ Offset (min)',
    sunCalcSunset: 'Switch Sunset',
    sunCalcError: 'Error',
    sunCalcManualLocation: 'Manual ({city})',
    sunCalcAutoLocation: 'Auto ({city})'
  },

  // Loading Page
  loading: {
    title: 'Opening snippet workspace',
    failed: 'The workspace could not finish starting. Retry or view logs.',
    openLogs: 'View logs',
    actionFailed: 'The action could not be completed. Please retry.'
  },

  // Notification
  notification: {
    title: 'Reminder',
    confirm: 'Got it',
    closeHint: 'Dismiss this alert without changing the schedule',
    remindLater: 'Remind me in {minutes} minutes'
  },

  // Scan Progress
  progress: {
    title: 'Indexing Data',
    completed: 'Indexing Complete',
    preparing: 'Preparing...',
    scanningApps: 'Scanning local applications',
    scanningBookmarks: 'Scanning browser bookmarks',
    scanningDesktopFiles: 'Scanning desktop files',
    loadingIcons: 'Loading local icons',
    savingToDatabase: 'Saving to database',
    desktopScanComplete: 'Scan complete: {desktopFiles} desktop files',
    scanComplete:
      'Scan complete: {apps} apps, {bookmarks} bookmarks, {desktopFiles} desktop files'
  },

  // Pin Window
  pin: {
    togglePin: 'Unpin',
    pinWindow: 'Pin Window',
    resetZoom: 'Reset Zoom',
    copyImage: 'Copy Image',
    saveImage: 'Save Image',
    closePin: 'Close Pin',
    destroyPin: 'Destroy Pin',
    ocrResult: 'OCR Result',
    viewOriginal: 'View Original',
    ocrPreviewAlt: 'OCR Preview',
    originalImageAlt: 'Original Image',
    ocrSourceAlt: 'OCR Source',
    recognizing: 'Recognizing',
    recognizeFailed: 'Recognition Failed',
    ocrMeasureFailed: 'Unable to create text measurement canvas',
    recognizeSuccess: 'Recognition Completed',
    noTextRecognized: 'No text recognized',
    copyText: 'Copy Text',
    translate: 'Translate',
    translating: 'Translating',
    translationProgress: 'Translating blocks: {completed}/{total}',
    ocrLanguage: 'OCR Language',
    ocrLanguageAuto: 'Auto',
    ocrLanguageZh: 'Chinese',
    ocrLanguageZhTw: 'Traditional Chinese',
    ocrLanguageEn: 'English',
    ocrLanguageJa: 'Japanese',
    ocrLanguageKo: 'Korean',
    unsupportedTranslateLanguage:
      'Translation currently supports Chinese and English only.',
    recognizeAgain: 'Recognize Again',
    saveAsText: 'Save as Text',
    showRecords: 'Show Records',
    hideRecords: 'Hide Records',
    more: 'More',
    minimize: 'Minimize',
    maximize: 'Maximize',
    close: 'Close',
    screenshotPreview: 'Screenshot Preview',
    screenshotPrefix: 'Screenshot',
    copySuccess: 'Copied successfully',
    copyFailed: 'Failed to copy',
    saveSuccess: 'Saved successfully',
    saveFailed: 'Failed to save',
    translateSuccess: 'Translated successfully',
    translateFailed: 'Failed to translate',
    offlineModelNotDownloaded:
      'Offline model is not downloaded. Download it in Translation Settings.',
    offlineModelNotActivated:
      'Offline model is not enabled. Enable it in Translation Settings.',
    sourceText: 'Source',
    selectedText: 'Selected Text',
    translationResult: 'Translation',
    viewResult: 'View Result',
    sourceImage: 'Source image',
    selectableTextView: 'Selectable text',
    selectableTextPreparing: 'Preparing the selectable text layer',
    nativeTextSelectionHint:
      'Drag to select text directly on the image; Ctrl+A to select all',
    showAiPanel: 'Show AI result',
    hideAiPanel: 'Hide AI result',
    aiRecognizedText: 'AI-recognized text',
    aiReadingImage: 'AI is reading the image',
    aiReadingHint:
      'The vision model preserves structure, lists, and punctuation',
    aiOcrRetryHint:
      'Enable a local AI vision model, then try recognition again',
    aiRecognizing: 'AI recognizing',
    aiVision: 'AI vision',
    rapidOcrFallback: 'Local OCR fallback',
    aiOcrFallbackNotice:
      'The vision model is unavailable, so local OCR returned the result',
    resultStats: '{sections} blocks · {characters} characters',
    copyAll: 'Copy all',
    selectSection: 'Select this block',
    aiRecognizeAgain: 'Recognize with AI',
    sectionKinds: {
      title: 'Title',
      paragraph: 'Paragraph',
      list: 'List',
      code: 'Code',
      table: 'Table'
    }
  },

  // Wallpaper Switcher Plugin
  wallpaperSwitcher: {
    sortBy: 'Sort by',
    topRange: 'Toplist period',
    relevance: 'Relevance',
    views: 'Views',
    asianWomen: 'Asian women',
    natureHint: 'Nature wallpapers in General and Anime categories by default',
    categorySelectionHint:
      'Click for single selection; Ctrl/⌘+click toggles multiple items. Keep at least one selected.',
    topRanges: {
      '1d': 'Last day',
      '3d': 'Last three days',
      '1w': 'Last week',
      '1M': 'Last month',
      '3M': 'Last three months',
      '6M': 'Last six months',
      '1y': 'Last year'
    },
    wallspicCategories: {
      general: 'All categories',
      brands: 'Brands',
      technology: 'Technology',
      city: 'City',
      sport: 'Sport',
      textures: 'Textures',
      abstract: 'Abstract',
      other: 'Other',
      animals: 'Animals',
      anime: 'Anime',
      food_and_drink: 'Food and drink',
      games: 'Games',
      space: 'Space',
      cars: 'Cars',
      music: 'Music',
      movies: 'Movies',
      flowers: 'Flowers',
      fantasy: 'Fantasy',
      aviation: 'Aviation',
      motorcycles: 'Motorcycles',
      nature: 'Nature',
      people: 'People',
      holidays_and_events: 'Holidays and events',
      weapon: 'Weapons'
    },
    title: 'Wallpaper Switcher',
    titleSubtitle: 'Desktop appearance workspace',
    wallhavenTitle: 'Online Wallpapers',
    back: 'Back',
    close: 'Close',
    openWallhaven: 'Open online wallpapers',
    provider: 'Wallpaper website',
    latest: 'Latest',
    loadedCount: '{count} loaded',
    loadMore: 'Load more',
    allLoaded: 'All loaded',
    repeatedPage: 'The source returned a repeated page. Refresh to try again.',
    sourceToggle: 'Wallpaper source switcher',
    categoryToggle: 'Wallpaper category switcher',
    unsupported:
      'Desktop wallpaper switching is not supported on this system. This plugin currently supports Windows only.',
    currentPreviewAlt: 'Current wallpaper preview',
    wallpaperPreviewAlt: 'Wallpaper preview',
    noCurrentWallpaper: 'No current wallpaper',
    currentDesktop: 'Current desktop',
    currentWallpaper: 'Current wallpaper:',
    source: 'Source:',
    sourceShort: 'Source',
    resolution: 'Resolution:',
    nextSwitch: 'Next switch:',
    switchNow: 'Switch now',
    switching: 'Switching',
    setFixed: 'Set fixed',
    mode: 'Mode',
    fixedImage: 'Fixed image',
    fixedImageCaption: 'Keep one image',
    localFolder: 'Local folder',
    localFolderCaption: 'Rotate your library',
    systemSettings: 'Windows Settings',
    wallhavenOnline: 'Online Library',
    wallhavenCaption: 'Discover online',
    chooseSource: 'Choose wallpaper source',
    ready: 'Ready',
    localLibrary: 'Local library',
    folderPath: 'Wallpaper folder',
    imagePath: 'Image file',
    change: 'Change',
    onlineSourceHint: 'Automatically fetch high-resolution wallpapers',
    browseOnline: 'Browse online library',
    browseOnlineHint: 'Filter, preview, and apply instantly',
    fixedModeHint: 'Stop rotation and keep this wallpaper',
    selectImage: 'Select image',
    select: 'Select',
    scan: 'Scan',
    folderCreateTimeHint: 'Switches in image creation time order',
    hot: 'Hot',
    toplist: 'Toplist',
    favorites: 'Most Favorited',
    hotWithLabel: 'Hot',
    toplistWithLabel: 'Toplist',
    favoritesWithLabel: 'Favorites',
    openOnlineGrid: 'Open online grid',
    switchRules: 'Switch rules',
    automationTitle: 'Automatic switching',
    automationHint: 'Keep your desktop fresh on your schedule',
    enableSchedule: 'Scheduled switching',
    scheduleRunning: 'Auto switch is running',
    schedulePaused: 'Auto switch is paused',
    interval: 'Interval',
    every: 'Every',
    minutes: 'minutes',
    rotationOrder: 'Rotation order',
    sequential: 'Sequential',
    random: 'Random',
    folderSortLabel: 'Sort by',
    folderSort: {
      createdAscending: 'Date created',
      fileNameAscending: 'File name',
      modifiedDescending: 'Recently modified'
    },
    type: 'Type',
    autoRestore: 'Restore scheduled task on startup',
    autoRestoreShort: 'Resume on launch',
    autoRestoreHint: 'Continue automatic switching next time',
    trayQuickSwitch: 'Tray quick switch',
    trayQuickSwitchHint:
      'Right-click the tray to switch without opening this window',
    cache: 'Cache',
    wallhavenCache: 'Online wallpaper cache',
    clearing: 'Clearing',
    clearCache: 'Clear cache',
    opening: 'Opening',
    openCache: 'Open cache',
    saving: 'Saving',
    saveSettings: 'Save settings',
    searchPlaceholder: 'Search keyword',
    clear: 'Clear',
    refresh: 'Refresh',
    loadingWallhaven: 'Loading online wallpapers...',
    retry: 'Retry',
    noWallpapers: 'No wallpapers available',
    preview: 'Preview',
    setWallpaper: 'Set wallpaper',
    setting: 'Setting',
    set: 'Set',
    preparingDownload: 'Connecting to source',
    waitingForSize: 'Getting file size',
    downloadReady: 'Download complete',
    downloadedSize: '{size} received',
    downloading: 'Downloading',
    download: 'Download',
    page: 'Page {page}',
    sourceNote: 'Source: {source}',
    prevPage: 'Previous',
    nextPage: 'Next',
    loadingPreview: 'Loading preview...',
    previewLoadFailed: 'Preview failed to load',
    downloadCache: 'Download cache',
    placeholders: {
      fixedImage: 'E:\\Wallpapers\\city.png',
      folder: 'E:\\Wallpapers',
      selectFolder: 'Choose a folder containing images',
      selectImage: 'Choose an image'
    },
    folderStatus: {
      notScanned: 'Folder not scanned yet',
      selectFirst: 'Select a local wallpaper folder',
      detected: 'Detected {count} available images'
    },
    categories: {
      general: 'General',
      anime: 'Anime',
      people: 'People',
      nature: 'Nature'
    },
    time: {
      secondsLater: 'in {count} seconds',
      minutesLater: 'in {count} minutes'
    },
    messages: {
      settingsSaved: 'Wallpaper settings saved',
      fixedSet: 'Fixed wallpaper set',
      selectFolderFirst: 'Select a wallpaper folder first',
      noImagesInFolder: 'No available images in this folder',
      wallpaperSwitched: 'Wallpaper switched',
      fitApplied: 'Fit mode applied',
      noCurrentToFix: 'No current wallpaper to set as fixed',
      cacheCleared: 'Cache cleared',
      wallhavenNetworkError:
        'Wallhaven connection failed. Please try again later or check your proxy/network.',
      onlineNetworkError:
        'Wallpaper website connection failed. Retry or check your proxy/network.',
      settingWallpaper: 'Setting wallpaper...',
      wallpaperSet: 'Wallpaper set',
      downloadingWallpaper: 'Downloading wallpaper...',
      wallpaperDownloaded: 'Wallpaper downloaded to cache',
      scheduleSwitchFailed: 'Scheduled switch failed'
    }
  },

  // Update Window
  update: {
    title: 'Software Update',
    currentVersion: 'Current Version',
    newVersion: 'New Version',
    releaseDate: 'Release Date:',
    releaseNotes: 'Release Notes',
    gettingData: 'Getting data...',
    startDownload: 'Starting download',
    downloading: 'Downloading',
    downloadComplete: 'Installer downloaded and cached.',
    cachedInstallerReady: 'Installer is cached. Choose when to install.',
    installing: 'Launching installer...',
    installSuccess:
      'Installer launched. Follow the prompts to finish updating.',
    installFailed: 'Installation failed',
    downloadFailed: 'Download failed',
    retryingDownload:
      'Download interrupted. Retrying automatically ({attempt}/{max})...',
    preparing: 'Preparing download...',
    downloadUpdate: 'Download Installer',
    updateLater: 'Update Later',
    updateNow: 'Update Now',
    installLater: 'Install Later',
    installNow: 'Install Now',
    installOnNextRestart: 'Install on Next Restart',
    installScheduledOnRestart:
      'Update will install automatically the next time the app starts.',
    readyToDownload: '{version} is available to download.',
    readyToRestart: '{version} is ready and will take effect after restart.',
    retryInstall: 'Retry Install',
    retryDownload: 'Retry Download',
    close: 'Close'
  },

  // Translate Window
  translate: {
    title: 'Translate',
    inputPlaceholder: 'Enter text to translate',
    speakText: 'Speak Text',
    deleteText: 'Delete Text',
    copyResult: 'Copy Result',
    translateBack: 'Translate Back',
    resultPlaceholder: 'Translation will appear here',
    copiedToClipboard: 'Copied to clipboard',
    tooManyRequests: 'Too many requests, please try again later',
    timeout: 'Translation timeout, check network',
    networkError: 'Network error, check connection',
    translateFailed: 'Translation failed, please retry',
    bingTranslate: 'Bing Translate',
    googleTranslate: 'Google Translate',
    offlineTranslate: 'Offline Translate',
    localAiTranslate: 'Local AI',
    offlineMark: 'O',
    offlineModelUnavailable:
      'Offline model is not downloaded. Download it in Settings.',
    offlineUnavailable:
      'Offline translation is unavailable. Install and enable it in Settings.',
    languages: {
      auto: 'Auto Detect',
      zh: 'Chinese (Simplified)',
      zh_tw: 'Chinese (Traditional)',
      en: 'English',
      ja: 'Japanese',
      ko: 'Korean',
      fr: 'French',
      de: 'German',
      ru: 'Russian',
      es: 'Spanish',
      pt_pt: 'Portuguese',
      pt_br: 'Brazilian Portuguese',
      vi: 'Vietnamese',
      id: 'Indonesian',
      th: 'Thai',
      ar: 'Arabic'
    }
  },

  // Screenshot Toolbar
  screenshot: {
    select: 'Select',
    rectangle: 'Rectangle',
    ellipse: 'Ellipse',
    line: 'Line',
    arrow: 'Arrow',
    pen: 'Pen',
    mosaic: 'Mosaic',
    text: 'Text',
    marker: 'Numbered Marker',
    undo: 'Undo',
    redo: 'Redo',
    pin: 'Pin',
    copy: 'Copy',
    save: 'Save',
    cancel: 'Cancel',
    confirm: 'Confirm',
    colorPicker: 'Color Picker',
    customColor: 'Custom Color',
    color: 'Color',
    lineWidth: 'Width',
    opacity: 'Opacity',
    fontSize: 'Font',
    mosaicSize: 'Size',
    cornerRadius: 'Corner radius',
    engine: 'Engine',
    brush: 'Brush',
    delete: 'Delete',
    ocr: 'OCR',
    translate: 'Translate'
  },

  // 404 Page
  errorPage: {
    notFound: 'Page Not Found',
    backHome: 'Back to Home'
  },

  // Content Item Context Menu
  contentItem: {
    orderSuccess: 'Note order saved',
    orderFailed: 'Could not change the note position. Refresh and try again.',
    moveOrderFailed:
      'The note was moved, but its position could not be saved. Please reorder it again.',
    dropToMove: 'Move here',
    currentCategory: 'Current',
    changeCategory: 'Change Category',
    changeCategorySuccess: 'Category changed successfully',
    changeCategoryFailed: 'Failed to change category',
    rename: 'Rename',
    delete: 'Delete',
    showInExplorer: 'Show in folder',
    uncategorized: 'Uncategorized',
    deleteConfirm: 'Delete snippet "{name}"?',
    deleteSuccess: 'Deleted successfully',
    deleteFailed: 'Failed to delete',
    codeSnippet: 'Snippet',
    note: 'Note'
  },

  // Search Result
  searchResult: {
    functions: 'Features',
    settings: 'Settings',
    content: 'Content',
    more: 'More',
    conversations: 'AI conversations',
    documents: 'Notes and snippets',
    bestMatch: 'Best match',
    bodyMatchLine: 'Line {line}',
    insertSnippet: 'Insert snippet',
    openNote: 'Open note',
    pagination: 'Search result pages',
    previousPage: 'Previous page',
    nextPage: 'Next page',
    pageRange: '{start}–{end} / {total}',
    pageStatus: 'Showing results {start} to {end} of {total}',
    newChatAction: '↵ New chat',
    navigate: 'Pages and settings',
    open: 'Open',
    select: 'Select',
    close: 'Close',
    all: 'All',
    apps: 'Apps',
    bookmarks: 'Bookmarks',
    files: 'Files',
    tools: 'Tools',
    code: 'Snippets',
    notes: 'Notes',
    search: 'Search',
    total: 'items',
    copyCode: 'Copy code',
    copySuccess: 'Code copied',
    copyFailed: 'Failed to copy code',
    backToSearch: 'Back to Search',
    backToResults: 'Back to Results'
  },

  configSearch: {
    placeholder: 'Search snippets, notes, tags, and folders...',
    emptyTitle: 'Search Current Workspace',
    emptyText:
      'Type to search snippets, notes, tags, and folders. Results open in the current workspace.',
    folderResultContent: 'Go to folder',
    navigate: 'Navigate',
    open: 'Open'
  },

  searchPreview: {
    noteNotFound: 'Note "{name}" was not found',
    fileLabel: 'File',
    previewTitle: 'Preview',
    unnamedTitle: 'Untitled',
    quickTools: {
      title: 'Quick Tool',
      calculator: 'Calculator',
      unitConverter: 'Unit Converter',
      currencyConverter: 'Currency Converter',
      currencyUnavailable: 'Exchange rate for {pair} is unavailable',
      currencyRetry: 'Check your connection and try the search again.',
      expression: 'Expression',
      recognizedUnits: 'Recognized Units',
      recognizedCurrencies: 'Recognized Currencies',
      subtitle: 'quick-tools generates an answer from the current query',
      copyResult: 'Copy Result',
      copyDetails: 'Copy Details',
      result: 'Conversion Result',
      input: 'Original Input',
      toolType: 'Tool Type',
      displayPolicy: 'Display Policy',
      summaryPolicy:
        'The result list shows a summary; the preview shows a structured answer.',
      date: 'Date {date}',
      latestDate: 'latest',
      provider: 'Data provided by {provider}',
      resultCount: 'Result {current} / {total}',
      cached: 'Cached'
    },
    showPanel: 'Show Preview Panel',
    hidePanel: 'Hide Preview Panel',
    saveVisibilityFailed:
      'Could not save the preview preference. Please try again.',
    expandPreview: 'Expand Preview',
    collapsePreview: 'Collapse Preview',
    previousMatch: 'Previous match in content',
    nextMatch: 'Next match in content',
    matchStatus: 'Content match {current} of {total}',
    availableActions: 'Available Actions',
    url: 'URL',
    path: 'Path',
    createdAt: 'Created At',
    size: 'Size',
    open: 'Open',
    revealFileLocation: 'Open File Location',
    openWithOtherWays: 'Open With Other Apps',
    pasteContent: 'Paste Content',
    copyCode: 'Copy',
    openInConfig: 'View in Config',
    name: 'Name',
    type: 'Type',
    category: 'Category',
    tags: 'Tags',
    imagePreviewFailed: 'Image preview failed to load',
    noPreviewItem: 'No preview item available',
    selectResultHint: 'Select a result on the left to see details here.',
    loading: 'Loading preview...',
    noPreviewContent: 'No preview content available',
    filePreviewTruncated: 'Only the beginning of this file is shown.',
    noContent: 'No content available',
    previewLoadFailed: 'Failed to load file preview',
    openApp: 'Open App',
    openAppAsAdmin: 'Open App as Administrator',
    openAppFolder: 'Open App Folder',
    openWebpage: 'Open Webpage',
    copyUrl: 'Copy URL',
    search: 'Search'
  },

  // Titlebar
  titlebar: {
    navigation: 'Page navigation',
    back: 'Back',
    forward: 'Forward',
    showSidebar: 'Show sidebar',
    hideSidebar: 'Hide sidebar',
    more: 'More',
    helpMenu: 'Help',
    aboutApp: 'About Snippets Code',
    windowMenu: 'Window',
    whatsNew: "What's New",
    currentRelease: 'Release notes for the current version {version}',
    checkUpdateMenu: 'Check for Updates…',
    viewUpdate: 'View Update…',
    exitApp: 'Quit Snippets Code',
    updateAvailable: 'Update available',
    version: 'Version {version}',
    userCenter: 'User Center',
    checkUpdate: 'Check Update',
    pinWindow: 'Pin Window',
    unpinWindow: 'Unpin Window',
    settings: 'Settings',
    minimize: 'Minimize',
    maximize: 'Maximize',
    restore: 'Restore',
    close: 'Close',
    // Git status
    gitSync: 'Git Sync',
    quickSearch: 'Quick Search',
    quickSearchPlaceholder:
      'Search snippets, notes, files, tags and commands...'
  },

  // User Center
  userCenter: {
    title: 'User Center',
    subtitle: 'View workspace, sync status, and snippet workspace details',
    appVersion: 'App Version',
    workspaceRoot: 'Workspace Root',
    notSet: 'Not Set',
    gitSyncStatus: 'Git Sync Status',
    configured: 'Configured',
    notConfigured: 'Not Configured',
    gitAccount: 'Git Account',
    gitEmail: 'Git Email',
    gitToken: 'GitHub Token',
    gitRemote: 'Remote Repository',
    gitConfigSection: 'Git Required Config',
    gitConfigSectionDesc:
      'After filling in these fields, use Git Sync settings to initialize the repository and pull or push data.',
    gitPluginUnavailableTitle: 'Git Sync Plugin Unavailable',
    gitPluginUnavailableDesc:
      'Install and enable the Git Sync plugin to show the required Git configuration here.',
    goToPluginSettings: 'Go to Plugin Settings',
    workspaceSetupTitle: 'Set Workspace First',
    workspaceSetupDesc:
      'Git config depends on the workspace directory. After setting a workspace, Git required config will appear in User Center.',
    goToWorkspaceSettings: 'Set Workspace',
    saveGitConfig: 'Save Git Config',
    gitConfigSaved: 'Git config saved',
    gitConfigSaveFailed: 'Failed to save Git config',
    gitConfigSaveWarningName: 'Please enter Git username',
    gitConfigSaveWarningEmail: 'Please enter Git email',
    gitConfigSaveWarningRemote: 'Please enter remote repository URL',
    gitSyncTitle: 'Git Sync',
    gitSyncDesc:
      'Use Git sync to synchronize notes to GitHub repository, with auto sync and pull on start support',
    gitSyncConfigured:
      'Git sync is configured, you can manage sync options in settings',
    goToSettings: 'Go to Settings',
    manageSettings: 'Manage Settings',
    quickActions: 'Quick Actions',
    openDataDir: 'Open Data Directory',
    openSettings: 'Open Settings',
    about: 'About',
    appDescription:
      'Snippets Code - A local-first frontend snippet and knowledge asset workspace',
    viewOnGitHub: 'View on GitHub',
    checkUpdate: 'Check Update',
    workspaceNotSet: 'Workspace not set',
    openDirFailed: 'Failed to open directory'
  },

  // Code Editor
  codeEditor: {
    lines: 'Lines',
    chars: 'Chars',
    language: 'Lang',
    formatCode: 'Format Code',
    formatUnsupported: 'Formatting is not supported for this language',
    formatFailed: 'Failed to format code',
    undo: 'Undo',
    redo: 'Redo',
    copyAll: 'Copy All',
    clipboardFailed: 'Clipboard operation failed'
  },

  // Note Editor
  noteEditor: {
    wikiLink: {
      label: 'Internal link suggestions',
      loading: 'Loading local documents…',
      empty: 'No documents available to link',
      missing: 'No matching document title',
      error: 'Could not load local documents'
    },
    returnToTop: 'Back to top',
    selectionChanged:
      'The note or its content has changed. Select the text again before replacing it.',
    documentStatus: 'Document status',
    properties: '{count} note properties',
    propertyLabels: {
      title: 'Title',
      type: 'Type',
      folder: 'Folder',
      tags: 'Tags',
      created: 'Created',
      modified: 'Modified',
      language: 'Language',
      framework: 'Framework',
      kind: 'Kind'
    },
    words: 'Words',
    chars: 'Chars',
    livePreview: 'Live Preview',
    sourceMode: 'Source Mode',
    readingView: 'Reading View',
    outline: 'Outline',
    toggleReading: 'Toggle Reading Mode',
    toggleEditing: 'Toggle Editing Mode',
    noHeadings: 'No Headings',
    noSearchResults: 'No matching headings found',
    searchHeadings: 'Search headings...',
    search: 'Search',
    collapseAll: 'Collapse All',
    expandAll: 'Expand All',
    scrollToActive: 'Scroll to Active'
  },

  // Editor Search
  editor: {
    searchPlaceholder: 'Find in document...',
    nextMatch: 'Next Match',
    previousMatch: 'Previous Match',
    matchCase: 'Match Case',
    closeSearch: 'Close Search'
  },

  // Backlinks
  backlinks: {
    updatedDocuments: 'Updated {links} internal links in {files} documents.',
    skippedAmbiguous: 'Skipped {count} ambiguous links.',
    updateFailures: '{count} updates failed. {path}: {reason}',
    ambiguousTarget:
      'Several documents match this link. Include the folder in the path.',
    statusCount: '{count} backlinks',
    title: 'Backlinks',
    togglePanel: 'Toggle Backlinks Panel',
    linkedReferences: 'Linked References',
    unlinkedMentions: 'Unlinked Mentions',
    noLinkedReferences: 'No other notes link to this file',
    noUnlinkedMentions: 'No other notes mention this file name',
    occurrences: ' references',
    searchPlaceholder: 'Search backlinks...',
    deleteWithBacklinks: 'Delete Fragment with Backlinks',
    deleteMessage:
      'Fragment "{title}" is referenced by {count} other fragment(s). These references will become invalid after deletion.',
    deleteOptions: 'Delete Options:',
    deleteOnly: 'Delete fragment only',
    deleteAndRemoveLinks: 'Delete fragment and remove reference links',
    updateSuccess: 'Successfully updated {count} fragment(s)',
    updatePartialFailed: 'Updated {success}, failed {failed}',
    deleteWithUpdate: 'Fragment deleted and {count} backlink(s) updated',
    deleteWithPartialUpdate:
      'Fragment deleted, {success} backlink(s) updated, {failed} failed'
  },

  // Editor Toolbar
  toolbar: {
    bold: 'Bold (Ctrl+B)',
    italic: 'Italic (Ctrl+I)',
    strikethrough: 'Strikethrough',
    code: 'Inline Code',
    heading: 'Heading',
    paragraph: 'Paragraph',
    heading1: 'Heading 1',
    heading2: 'Heading 2',
    heading3: 'Heading 3',
    heading4: 'Heading 4',
    heading5: 'Heading 5',
    heading6: 'Heading 6',
    bulletList: 'Bullet List',
    orderedList: 'Ordered List',
    taskList: 'Task List',
    blockquote: 'Blockquote',
    codeBlock: 'Code Block',
    link: 'Link',
    table: 'Insert Table',
    horizontalRule: 'Horizontal Rule'
  },

  // Editor Context Menu
  contextMenu: {
    copyImage: 'Copy Image',
    addLink: 'Add Link',
    addExternalLink: 'Add External Link',
    textFormat: 'Text Format',
    paragraphSettings: 'Paragraph Settings',
    insert: 'Insert',
    bold: 'Bold',
    italic: 'Italic',
    strikethrough: 'Strikethrough',
    highlight: 'Highlight',
    code: 'Code',
    clearFormat: 'Clear Format',
    bulletList: 'Bullet List',
    orderedList: 'Ordered List',
    taskList: 'Task List',
    heading1: 'Heading 1',
    heading2: 'Heading 2',
    heading3: 'Heading 3',
    heading4: 'Heading 4',
    heading5: 'Heading 5',
    heading6: 'Heading 6',
    paragraph: 'Paragraph',
    blockquote: 'Blockquote',
    footnote: 'Footnote',
    table: 'Table',
    tableOperations: 'Table Actions',
    insertTableTitle: 'Insert Table',
    resizeTable: 'Resize Table',
    tableRows: 'Rows',
    tableColumns: 'Columns',
    tableCell: 'Row {row}, column {column}',
    alignLeft: 'Align Left',
    alignCenter: 'Align Center',
    alignRight: 'Align Right',
    tableAlignmentScope: 'Alignment scope',
    alignCurrentColumn: 'Current column',
    alignEntireTable: 'Entire table',
    tableAlignmentAction: '{scope}: {alignment}',
    moreTableActions: 'More Table Actions',
    addRowBefore: 'Add Row Above',
    addRowAfter: 'Add Row Below',
    deleteRow: 'Delete Current Row',
    addColumnBefore: 'Add Column Left',
    addColumnAfter: 'Add Column Right',
    deleteColumn: 'Delete Current Column',
    deleteTable: 'Delete Table',
    callout: 'Callout',
    horizontalRule: 'Horizontal Rule',
    codeBlock: 'Code Block',
    mathBlock: 'Math Block',
    database: 'New Database',
    cut: 'Cut',
    copy: 'Copy',
    paste: 'Paste',
    pasteAsPlainText: 'Paste as Plain Text',
    selectAll: 'Select All',
    enterUrl: 'Enter URL',
    urlPlaceholder: 'Enter link URL',
    cancel: 'Cancel',
    confirm: 'Confirm'
  },

  // Fragment Type Selector
  fragmentType: {
    selectType: 'Create New Content',
    newSnippet: 'New Snippet',
    noteName: 'Note name',
    snippetName: 'Snippet name',
    nameHint: 'Choose a short, recognizable name.',
    untitledNote: 'Untitled note',
    untitledSnippet: 'Untitled snippet',
    createIn: 'Create in: {folder}',
    creationFolderMissing:
      'The target folder no longer exists. Select a folder before creating content.',
    codeSnippet: 'Snippet',
    codeSnippetDesc: 'Store and manage code with syntax highlighting',
    note: 'Note',
    noteDesc: 'Create rich text notes with formatting'
  },

  // Screenshot Tool
  screenshotTool: {
    recognizingTranslation: 'Recognizing and translating...',
    startingAi: 'Starting the AI model service...',
    translatingWithAi: 'Translating the image with AI...',
    hierarchyHint: '{current}/{total}  Scroll / Tab to switch levels',
    translationPluginDisabled:
      'OCR is complete. Install and enable the Translation plugin to translate the text.',
    modelTimeout: 'Model loading timed out. Please try again.',
    offlineFailed: 'Offline translation failed: {error}',
    translationTimeout: 'Translation timed out. Check your network connection.',
    translationNetworkError:
      'Translation failed. Check your network connection.',
    partialTranslation:
      'Some text could not be translated. The original text was kept.',
    visionModelRequired:
      'Configure a vision model (mmproj) in Local AI to translate images.',
    aiTranslationFailed: 'AI image translation failed: {error}',
    ocrLowQuality:
      'OCR quality is too low. Select clearer text with the correct orientation.',
    ocrUnavailable:
      'RapidOCR is not configured. Screenshot text cannot be recognized.',
    ocrTranslationFailed: 'OCR translation failed',
    loading: 'Loading screenshot...',
    dragToSelect: 'Drag to select area',
    pressEscToClose: 'Press ESC to close',
    colorPicker: 'Color Picker'
  },

  screenRecorder: {
    title: 'Screen Recorder',
    dragToSelect: 'Drag to select recording area',
    pickRegionHint:
      'Click Pick Region, then hold and drag on the screen to choose the recording area.',
    pickRegion: 'Pick Region',
    picking: 'Picking...',
    width: 'W',
    height: 'H',
    start: 'Start Recording',
    pause: 'Pause',
    resume: 'Resume',
    stop: 'Stop',
    cancel: 'Cancel',
    export: 'Export',
    exportSettings: 'Export Settings',
    exporting: 'Compressing and exporting...',
    exportDone: 'Export Complete',
    trimTitle: 'Trim recording',
    trimHint: 'Drag the yellow handles to choose the section to keep',
    trimPreview: 'Trim preview',
    trimPreparing: 'Preparing trim preview...',
    previewUnavailable:
      'Preview is unavailable; the selected range can still be exported',
    trimDuration: 'Duration',
    previewCurrentTime: 'Current preview time',
    trimStart: 'Trim start',
    trimEnd: 'Trim end',
    playPreview: 'Play preview',
    pausePreview: 'Pause preview',
    discardClip: 'Discard and record again',
    copyClip: 'Copy to clipboard',
    copiedClip: 'GIF copied to clipboard',
    exportClip: 'Export clip',
    format: 'Format',
    fps: 'Frame Rate',
    quality: 'Quality',
    qualityHigh: 'High',
    qualityStandard: 'Standard',
    qualitySmall: 'Small File',
    showCursor: 'Show Cursor',
    showCursorOn: 'Show cursor while recording',
    showCursorOff: 'Hide cursor while recording',
    savePath: 'Save Path',
    openFile: 'Open File',
    openFolder: 'Open Folder',
    recordAgain: 'Record Again',
    open: 'Open',
    folder: 'Folder',
    again: 'Again',
    savedWithAudio: 'Saved · On',
    savedWithoutAudio: 'Saved · Off',
    cancelExport: 'Cancel Export',
    minimize: 'Minimize',
    snapToWindow: 'Drag onto a target window and release to align',
    audioStatus: 'System audio recording status',
    gifAudioUnsupported: 'GIF does not support audio',
    audioMeterUnavailable:
      'Audio is enabled; unavailable live metering does not affect system-audio export',
    audioRecorded: 'Recorded audio: {device}',
    audioDeviceMissing:
      'No available audio device was detected; the exported video will have no audio',
    none: 'None',
    systemAudioUnavailable:
      'No system-audio or stereo-mix device was found. Microphone audio is not recorded automatically. Available audio devices: {devices}',
    audioEnabled:
      'Audio recording is enabled. System audio is captured with WASAPI Loopback',
    audioDisabled: 'Audio recording is disabled',
    recordingAreaOutOfBounds:
      'The recording area is outside the screen bounds. Select the area again.',
    viewportNotReady: 'The recording viewport is not ready',
    recordingAreaTooSmall:
      'The recording area is too small. Enlarge the recorder window.',
    preparingGif: 'Preparing GIF frames',
    preparingMp4: 'Preparing MP4 export',
    debugLog: 'Debug log',
    saveRecording: 'Save Recording',
    ffmpegMissing:
      'FFmpeg was not found. Install or configure FFmpeg before recording.'
  },

  // Snippet Preview
  snippetPreview: {
    untitled: 'Untitled Snippet',
    pleaseInput: 'Please input',
    copyAndClose: 'Copy & Close',
    close: 'Close',
    openDetail: 'View Details',
    noContent: 'No Content'
  },

  // Tag Management
  tags: {
    tag: 'Tag',
    tags: 'Tags',
    addTag: 'Add Tag',
    inputPlaceholder: 'Enter tag name',
    emptyTag: 'Tag cannot be empty',
    noComma: 'Tag cannot contain comma',
    duplicateTag: 'Tag already exists',
    filterByTag: 'Filter by Tag',
    allTags: 'All Tags',
    groupLabel: '{tag}, linked files: {count}',
    noTags: 'No tags',
    renameTag: 'Rename Tag',
    copyTagName: 'Copy Tag Name',
    showInFolder: 'Show in Folder',
    manageTags: 'Manage Tags',
    removeFromCurrentTag: 'Remove from Current Tag',
    removeTag: 'Remove Tag',
    remove: 'Remove',
    removeGroupConfirm:
      'Remove the tag “{tag}” from {count} linked files? The files will not be deleted.',
    removeContentConfirm: 'Remove the tag “{tag}” from “{title}”?',
    expandAll: 'Expand All Tags',
    collapseAll: 'Collapse All Tags',
    changeUnavailable:
      'Could not update the tag. Finish any pending saves or draft recovery.',
    changeFailed: 'Could not update the tag',
    changePartial:
      'Could not update {count} of {total} files. You can retry the remaining files.',
    clickToFilter: 'Click tag to view related snippets'
  },

  // Error Handling
  gitErrors: {
    network: {
      title: 'Network Connection Failed',
      message:
        'Unable to connect to the remote repository. Check your network connection.',
      suggestions: [
        'Check your network connection',
        'Check whether a proxy is required to access GitHub',
        'Try connecting with SSH',
        'Check whether a firewall is blocking Git'
      ]
    },
    auth: {
      title: 'Authentication Failed',
      message: 'Git authentication failed. Check your access token.',
      suggestions: [
        'Check that your GitHub personal access token is valid',
        'Check that the token has the required repository permissions',
        'Check whether the token has expired',
        'Generate a new token and update the settings'
      ]
    },
    conflict: {
      title: 'Merge Conflict',
      message:
        'Local and remote changes conflict and need to be resolved manually.',
      suggestions: [
        'Use Manual Merge to resolve each conflict',
        'Use Force Pull to keep the remote version',
        'Use Force Push to keep the local version'
      ]
    },
    not_found: {
      title: 'Repository Not Found',
      message: 'The remote repository does not exist or has been deleted.',
      suggestions: [
        'Check the remote repository URL',
        'Check whether the repository was deleted or renamed',
        'Check whether the repository exists on GitHub',
        'Reconfigure the repository if it needs to be recreated'
      ]
    },
    permission: {
      title: 'Permission Denied',
      message:
        'You do not have permission to access or push to this repository.',
      suggestions: [
        'Check that the token has write access to the repository',
        'Check whether you have been invited to the repository',
        'Check whether the repository is private'
      ]
    },
    git_not_installed: {
      title: 'Git Not Installed',
      message: 'Git is not installed. Install Git before continuing.',
      suggestions: [
        'Download and install Git from https://git-scm.com',
        'Restart the application after installing Git',
        'Check that the git command runs in your terminal'
      ]
    },
    not_a_repo: {
      title: 'Not a Git Repository',
      message: 'The current directory is not a Git repository.',
      suggestions: [
        'Initialize a Git repository first',
        'Or configure an existing Git repository'
      ]
    },
    no_remote: {
      title: 'No Remote Configured',
      message: 'No remote repository URL is configured.',
      suggestions: [
        'Configure a remote repository URL in settings',
        'Check that the GitHub repository has been created',
        'Add a remote using HTTPS or SSH'
      ]
    },
    unknown: {
      title: 'Unknown Error',
      message: 'An unknown error occurred. Check the detailed logs.',
      suggestions: [
        'Restart the application',
        'Check your Git settings',
        'Check the console logs for details',
        'Report the issue if it persists'
      ]
    }
  },

  relativeTime: {
    justNow: 'Just now',
    minutesAgo: '{count} minute ago | {count} minutes ago',
    hoursAgo: '{count} hour ago | {count} hours ago',
    daysAgo: '{count} day ago | {count} days ago'
  },
  syncStatus: {
    local: 'Local Workspace',
    syncing: 'Syncing',
    pending: 'Pending Sync',
    error: 'Sync Error',
    synced: 'Workspace Synced',
    disabled: 'Git sync is disabled',
    pluginDisabled: 'The Git plugin is disabled',
    pendingFiles: '{count} file pending sync | {count} files pending sync',
    openSettings: '{status}. Click to view Git settings',
    lastSync: 'Last sync: {time}',
    badges: { local: 'LOCAL', syncing: 'SYNC', error: 'ERR', synced: 'ONLINE' }
  },
  errors: {
    navigationFailed: 'Navigation failed: {error}',
    requestTimeout: 'The request timed out. Please try again.',
    workspaceNotWritable:
      'The workspace is not writable. Check its permissions or choose a writable directory.',
    apiFailedRetry: 'The API request failed. Please try again.',
    databaseFailedRetry: 'The database operation failed. Please try again.',
    commandFailed: 'The system command failed.',
    // API Errors
    invalidFragmentType: 'Invalid fragment type. Must be "code" or "note"',
    invalidFormat: 'Invalid content format',
    invalidMetadata: 'Invalid metadata format',
    invalidJson: 'Invalid JSON format',
    apiCallFailed: 'Operation failed: {message}',
    networkError: 'Network error, please check connection',
    unknownError: 'Unknown error, please retry',

    // Editor Errors
    editorLoadFailed: 'Editor failed to load',
    editorInitFailed: 'Editor initialization failed, please refresh',
    editorNotReady: 'Editor not ready',

    // Save Errors
    saveFailed: 'Save failed',
    saveFailedRetry: 'Save failed, please retry',
    saveFailedDetail: 'Save failed: {message}',

    // Load Errors
    loadFailed: 'Load failed',
    loadFailedRetry: 'Load failed, please retry',
    loadFailedDetail: 'Load failed: {message}',

    // Conversion Errors
    conversionFailed: 'Type conversion failed',
    conversionFailedDetail: 'Type conversion failed: {message}',
    conversionFailedRetain: 'Type conversion failed, retaining original type',

    // Validation Errors
    validationFailed: 'Data validation failed',
    emptyTitle: 'Title cannot be empty',
    emptyContent: 'Content cannot be empty',
    invalidParameter: 'Invalid parameter',

    // General Errors
    operationFailed: 'Operation failed',
    operationCancelled: 'Operation cancelled',
    timeout: 'Operation timeout',
    permissionDenied: 'Permission denied'
  },

  // Translation Settings
  translation: {
    title: 'Translation',
    defaultEngine: 'Default Engine',
    defaultEngineDesc:
      'Choose the default engine for screenshots, selections and both translate-and-replace shortcuts',
    google: 'Google Translate',
    bing: 'Bing Translate',
    offline: 'Offline Translate',
    localAi: 'Local AI',
    engineSaved: 'Translation engine saved',
    engineSaveFailed: 'Failed to save translation engine',
    offlineModel: 'Offline Model',
    offlineModelDesc:
      'Download offline translation model for use without network',
    modelLoading: 'Loading model...',
    modelReady: 'Model ready',
    modelActivated: 'Activated (lazy load)',
    modelCached: 'Model cached (not activated)',
    modelNotLoaded: 'Model not loaded',
    runtimeMissing: 'Runtime not installed',
    runtimeInstalling: 'Installing runtime...',
    installRuntime: 'Install Runtime',
    runtimeMarketplaceMissing:
      'translation-offline-runtime resource package was not found in the marketplace',
    runtimeInstallSuccess: 'Offline translation runtime installed',
    runtimeInstallFailed: 'Failed to install offline translation runtime',
    runtimeInstallVerifyFailed:
      'The runtime installation is incomplete. Required files are still missing; check the network and retry',
    runtimeLoadVerifyFailed:
      'Runtime files were downloaded but failed to load. Reinstall the runtime and retry',
    runtimeMissingInstallFirst:
      'Please install the offline translation runtime first',
    loadModel: 'Download Model',
    activateModel: 'Activate Model',
    deleteModel: 'Delete Model',
    modelLoadSuccess: 'Offline translation model loaded',
    modelLoadFailed: 'Model load failed, please retry',
    modelCacheIncomplete:
      'The model was not fully saved to the local cache. Check available disk space and browser storage permissions, then retry.',
    modelDeleted: 'Offline translation model deleted',
    modelDeleteFailed: 'Failed to delete model',
    modelInfo: 'Model Info',
    modelInfoDesc: 'Information about the loaded offline translation model',
    modelName: 'Model Name',
    modelSize: 'Model Size',
    supportLang: 'Supported Languages',
    enToZh: 'English → Chinese',
    cacheStorageLocation: 'Browser Cache Storage (App Data Directory)',
    indexedDBLocation: 'Browser IndexedDB (App Data Directory)',
    usage: 'Usage Tips',
    usageDesc: 'Tips for using offline translation',
    usageTip1:
      'First load downloads ~120MB of model files (runtime resources are installed separately)',
    usageTip2: 'Model is cached locally after download, no re-download needed',
    usageTip3: 'Offline translation only supports English to Chinese',
    usageTip4: 'Model must be activated before using offline translation',
    preparingModel: 'Preparing model...',
    fileComplete: 'File complete: {file}',
    downloading: 'Downloading: {file}',
    completed: 'Done',
    failed: 'Failed',
    waiting: 'Waiting',
    downloadProgress: 'Download Progress',
    downloadProgressDesc: 'Model file download status'
  },

  localAi: {
    title: 'Local AI',
    showEarlierMessages: 'Show earlier messages ({count} remaining)',
    savedNotes: {
      saveReply: 'Save as note',
      openSaved: 'Open saved note',
      savedReply: 'AI answer',
      inbox: 'AI Inbox',
      saved: 'Saved to {folder}',
      attribution: 'AI generated · {model} · {date}. Verify before use.',
      unknownModel: 'Unknown model',
      savedNoteMissing:
        'The saved note is missing or unavailable. Its saved status has been reset. Save it again or restore it from the workspace trash.',
      workspaceChanged:
        'The workspace has changed. Return to the workspace containing the saved note and try again.'
    },
    contextTooLarge:
      'The current message exceeds the model context budget. Shorten it or increase the model context.',
    settings: 'Settings',
    openChat: 'Open Chat',
    chatTitle: 'AI Chat',
    chatPrivacySubtitle: 'Privacy-first, unrestricted, always available',
    chatSubtitle: 'Offline model chat, translation, and assistance',
    chatEmpty: 'Start by typing a message',
    chatPlaceholder: 'Describe your goal, context, and desired outcome…',
    inputHint: 'Enter · Shift+Enter',
    privateWorkspace: 'Private local workspace',
    chatWelcomeTitle: 'What would you like to accomplish?',
    chatWelcomeDesc:
      'Start with a clear goal. I can help organize information, explain code, translate content, or develop an idea.',
    quickStart: 'Quick start',
    quickStartHint: 'Choose a common task, then add your details',
    composerLabel: 'Message',
    privateLocalHint: 'Conversations are processed by your local model',
    dragDropHint: 'Drop files or paste images',
    newChat: 'New Chat',
    newChatTitle: 'New Chat',
    recent: 'Recent Chats',
    clearAllChats: 'Clear all chats',
    clearAllChatsConfirm:
      'Delete every chat and its attachment data? This cannot be undone.',
    clearAllChatsSuccess: 'All chats and attachment data were cleared',
    searchHistory: 'Search chats',
    collapseSidebar: 'Collapse sidebar',
    expandSidebar: 'Expand sidebar',
    backToSettings: 'Back to Settings',
    serviceNotStarted: 'Service not started',
    onDemandHint: 'Starts on demand when sending',
    now: 'just now',
    quickPromptSummary: 'Summarize this content',
    quickPromptSummaryDesc: 'Extract key points, conclusions, and actions',
    quickPromptTranslate: 'Translate and keep Markdown',
    quickPromptTranslateDesc: 'Preserve tone, structure, and formatting',
    quickPromptCode: 'Explain this code',
    quickPromptCodeDesc: 'Walk through logic, dependencies, and risks',
    quickPromptRegex: 'Generate a regular expression',
    quickPromptRegexDesc: 'Build a pattern with practical examples',
    enhancePrompt: 'Enhance prompt',
    enhancePromptDesc:
      'Use local AI to clarify the goal, constraints, and output format',
    enhanceNeedsPrompt: 'Enter a prompt before enhancing it',
    enhancingPrompt: 'Enhancing',
    enhancePromptEmpty: 'The model did not return a usable enhanced prompt',
    enhancePromptLanguageMismatch:
      'The model did not return a Chinese result, so the original input was kept',
    enhancePromptFailed: 'Failed to enhance prompt',
    viewAllChats: 'View all chats',
    modelLabel: 'Model',
    contextLabel: 'Context',
    localModel: 'Local Model',
    defaultContext: 'Default',
    today: 'Today',
    yesterday: 'Yesterday',
    daysAgo: '{count} days ago',
    weeksAgo: '{count} weeks ago',
    thoughtFor: 'Thought for {seconds} seconds',
    regenerate: 'Regenerate',
    previousVersion: 'Previous response version',
    nextVersion: 'Next response version',
    messageVersion: 'Response version {current}/{total}',
    branchChat: 'Branch',
    branchCreated: 'Branched chat created',
    like: 'Like',
    dislike: 'Dislike',
    outputLabel: 'Output',
    totalTokens: 'Total {count} token',
    inputTokens: 'Input {count} token',
    outputTokens: 'Output {count} token',
    elapsedSeconds: '{seconds}s',
    attachment: 'Image / Attachment',
    addAttachment: 'Add files or images',
    attachmentPreview: 'Image preview',
    previewAttachment: 'Preview attachment image',
    attachmentParsed: 'Parsed',
    attachmentPending: 'Parsing',
    attachmentTruncated: 'Parsed, truncated',
    attachmentLimit: 'You can add up to 5 attachments.',
    attachmentPendingBlock:
      'Attachments are still parsing. Please wait before sending.',
    attachmentErrorBlock: 'Remove failed or unsupported attachments first',
    attachmentReadFailed: 'Failed to read attachment',
    unsupportedAttachment: 'This file type cannot be parsed directly.',
    unsupportedDocument:
      'This file type cannot be parsed directly. PDF, Word, and Excel parsing can be added later.',
    textFileTooLarge: 'Text files over 1 MB cannot be parsed.',
    imageTooLarge: 'Images over 5 MB cannot be sent.',
    visionUnavailable:
      'Vision is not enabled or mmproj is not configured, so images cannot be recognized.',
    codeCopied: 'Code copied',
    copied: 'Copied',
    feedbackSaved: 'Feedback saved',
    moreComingSoon: 'More actions coming soon',
    send: 'Send',
    stopGenerating: 'Stop generating',
    stoppingGeneration: 'Stopping generation',
    outputLimitReached:
      'Reached the per-response output limit. Set max tokens to 0 in Settings to remove the limit.',
    contextLimitReached:
      'Reached the context limit of the running service. Make sure the service restarted with the latest context setting, or increase the context length and continue.',
    streamInterrupted:
      'The generation stream disconnected before completion. The partial response above was kept.',
    contextExceeded:
      'The request exceeded the actual context length of the running service. If settings were just changed, the service will restart with the latest settings; resend the message, or increase the context length / start a fresh chat if it continues.',
    generationStopped: 'Generation stopped.',
    repetitionStopped:
      'A repetitive output loop was detected, so generation was stopped automatically.',
    previousAnswerTail:
      '[Previous response was too long; only its tail is kept for continuation]',
    reasoningTitle: 'Think',
    thinkingEnabled: 'Thinking is on',
    thinkingDisabled: 'Thinking is off',
    jumpToLatest: 'Jump to latest',
    modelChanged: 'Model changed and saved',
    you: 'You',
    youShort: 'You',
    assistant: 'AI',
    thinking: 'Thinking...',
    generating: 'Generating...',
    chatFailed: 'Local AI request failed',
    modelRuntime: 'Model and Runtime',
    modelRuntimeDesc:
      'Choose the main GGUF model, optional mmproj file, and llama-server runtime',
    modelDir: 'Model Dir',
    modelDirPlaceholder:
      'Choose the local directory containing your GGUF models',
    mainModel: 'Main Model',
    mmprojModel: 'mmproj',
    mainModelConfigured: 'Main model configured',
    mmprojConfigured: 'mmproj configured',
    visionAvailable: 'Vision available',
    runtimePath: 'Runtime',
    runtimePathPlaceholder:
      'Leave blank to use the local-ai-llama-runtime resource package',
    chooseModelDir: 'Choose model directory',
    chooseRuntime: 'Choose llama-server.exe',
    runtimeOverview: 'Runtime Status',
    runtimeOverviewDesc:
      'Check runtime, model, service, and resource estimate status',
    serviceControl: 'Service Control',
    serviceControlDesc:
      'Local AI starts on demand and stops automatically after idle time',
    serviceAddress: 'Service address',
    startService: 'Start Service',
    restartService: 'Restart Service',
    stopService: 'Stop Service',
    serviceStarted: 'Local AI service started',
    serviceRestarted: 'Local AI service restarted',
    serviceStoppedMsg: 'Local AI service stopped',
    serviceStartFailed: 'Start failed',
    serviceRestartFailed: 'Restart failed',
    serviceStopFailed: 'Stop failed',
    inferenceParams: 'Inference Parameters',
    inferenceParamsDesc:
      'Control context size, GPU layers, threads, and batch sizes',
    ctxSize: 'Context',
    gpuLayers: 'GPU Layers',
    threads: 'Threads',
    batchSize: 'Batch',
    ubatchSize: 'Ubatch',
    mainGpu: 'Main GPU',
    acceleration: 'Acceleration',
    accelerationDesc:
      'Control CUDA offload, KV cache, and memory mapping behavior',
    flashAttn: 'Flash Attention',
    kvOffload: 'KV GPU Offload',
    mmap: 'Memory Map',
    lifecycle: 'Lifecycle',
    lifecycleDesc: 'Control startup and idle auto-stop behavior',
    autoStart: 'Start on first use',
    keepAlive: 'Keep running',
    idleTimeout: 'Idle minutes',
    requestTimeout: 'Request seconds',
    generation: 'Generation',
    generationDesc:
      'Control sampling, repetition penalty, and max tokens per response',
    temperature: 'Temperature',
    topP: 'Top P',
    topK: 'Top K',
    minP: 'Min P',
    repeatPenalty: 'Repeat penalty',
    repeatLastN: 'Penalty window',
    maxTokens: 'Maximum output tokens (0 = auto)',
    port: 'Port',
    estimatedMemory: 'Estimated memory usage',
    estimateBeta: 'Estimate',
    total: 'Total',
    bottleneck: 'Bottleneck',
    bottleneckUnknown: 'Waiting for config',
    bottleneckCpu: 'CPU-heavy inference',
    bottleneckMemory: 'Memory pressure',
    bottleneckBalanced: 'Balanced',
    runtimeReady: 'Runtime ready',
    runtimeMissing: 'Runtime missing',
    modelReady: 'Model ready',
    modelMissing: 'Main model missing',
    noAvailableModel:
      'No local AI model is available. Open Settings → Local AI, select a folder containing GGUF files, and choose a main model.',
    detectModels: 'Detect Models',
    serviceHealthy: 'Service running',
    serviceStarting: 'Service starting',
    serviceStopped: 'Service stopped',
    serviceIdleStopped: 'Service stopped due to inactivity',
    refreshFailed: 'Refresh failed',
    configSaved: 'Local AI config saved',
    configSaveFailed: 'Save failed',
    paramHints: {
      modelDir: 'Local directory scanned for GGUF models.',
      mainModel: 'Main GGUF model to load. Changing it restarts the service.',
      mmprojModel:
        'Optional multimodal projection model. Text models can leave it empty.',
      runtimePath:
        'Path to llama-server.exe. Leave empty to use the bundled runtime.',
      ctxSize: 'Context window size. Larger values use more RAM/VRAM.',
      gpuLayers:
        'Model layers offloaded to GPU. Higher is faster but uses more VRAM.',
      threads:
        'CPU inference threads. Too many can reduce system responsiveness.',
      batchSize: 'Batch size. Affects throughput and memory usage.',
      ubatchSize: 'Micro-batch size for controlling peak VRAM use.',
      mainGpu: 'Primary GPU index in multi-GPU systems.',
      flashAttn:
        'Use Flash Attention when supported to reduce memory and improve speed.',
      kvOffload:
        'Place KV cache on GPU for faster long-context generation at VRAM cost.',
      mmap: 'Memory-map model files. Usually recommended.',
      autoStart:
        'Start the local AI service automatically when a request is sent.',
      keepAlive: 'Keep the service running to reduce first-token latency.',
      idleTimeout: 'How long the service may stay idle before stopping.',
      requestTimeout: 'Maximum wait time for a single request.',
      temperature:
        'Sampling randomness. Higher values are more creative and less stable.',
      topP: 'Nucleus sampling threshold. Lower values reduce drift.',
      topK: 'Limit candidate tokens. 0 usually disables this filter.',
      minP: 'Filter low-probability tokens. Moderate values reduce nonsense.',
      repeatPenalty: 'Penalty applied to repeated tokens.',
      repeatLastN: 'Token window used by the repetition penalty.',
      maxTokens:
        'In auto mode, chat reserves about half the context window for the reply. It can generate more when space allows.',
      port: 'Local llama-server port.'
    }
  }
};
