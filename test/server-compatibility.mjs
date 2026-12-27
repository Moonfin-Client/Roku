import assert from 'node:assert/strict';
import { readFile as rawReadFile, writeFile, mkdtemp, rm, glob, access, readdir } from 'node:fs/promises';
const readFile = async (...args) => {
    const res = await rawReadFile(...args);
    return typeof res === 'string' ? res.replace(/\r\n/g, '\n') : res;
};
import { tmpdir } from 'node:os';
import path from 'node:path';
import bsc from 'brighterscript';
import brs from 'brs-node';
import sceneGraph from 'brs-node/bin/brs-sg.node.js';
import bslib from '@rokucommunity/bslib';

brs.registerExtension(() => new sceneGraph.BrightScriptExtension());

// The device reads \1 to \9 in a Replace or ReplaceAll replacement as captured groups and $ as itself.
// brs-node hands ReplaceAll its replacement untouched and reads every \ in Replace as a $, and its
// ReplaceAll leaves the regex global, so both run here on a copy of the pattern.
const deviceReplacement = text => text.replace(/\$/g, '$$$$').replace(/\\([1-9])/g, '$$$1');
const originalRegisterMethods = brs.types.RoRegex.prototype.registerMethods;
brs.types.RoRegex.prototype.registerMethods = function (methods) {
    const replacing = (name, global) => new brs.types.Callable(name, {
        signature: {
            args: [
                new brs.types.StdlibArgument('str', brs.types.ValueKind.String),
                new brs.types.StdlibArgument('replacement', brs.types.ValueKind.String),
            ],
            returns: brs.types.ValueKind.String,
        },
        impl: (_interpreter, str, replacement) => {
            const flags = this.jsRegex.flags.replace('g', '') + (global ? 'g' : '');
            return new brs.types.BrsString(str.value.replace(new RegExp(this.jsRegex.source, flags), deviceReplacement(replacement.value)));
        },
    });
    assert.ok(this.replace && this.replaceAll, 'brs-node built roRegex differently, so the Replace stand ins need a look');
    const stand = new Map([[this.replace, replacing('replace', false)], [this.replaceAll, replacing('replaceAll', true)]]);
    methods.ifRegex = methods.ifRegex.map(method => stand.get(method) ?? method);
    return originalRegisterMethods.call(this, methods);
};

// Execute production functions after BrighterScript transpilation. Only the server answers, the
// user registry and the authentication context are replaced with deterministic fixtures; the
// device registry starts empty on every run.
const selections = {
    'source/utils/serverCompatibility.bs': null,
    'source/utils/accentFolding.bs': null,
    'source/utils/fontRegistry.bs': null,
    'source/utils/fontApply.bs': null,
    'source/utils/startupPrefetch.bs': null,
    'source/utils/libraryFilters.bs': null,
    'source/utils/itemMenu.bs': null,
    'source/utils/logRedaction.bs': null,
    'source/utils/youtubeTrailer.bs': null,
    'source/utils/tmdbReviews.bs': null,
    'source/utils/episodeCast.bs': null,
    'source/utils/detailCompatibility.bs': null,
    'source/utils/parentalFilter.bs': null,
    'source/utils/externalList.bs': null,
    'source/utils/seasonalRow.bs': null,
    'source/utils/galleryGlow.bs': null,
    'source/utils/afterHours.bs': null,
    'source/utils/seasonalEffects.bs': null,
    'source/utils/liveRecovery.bs': null,
    'source/utils/deviceCapabilities.bs': ['getSubtitleProfiles', 'transcodableAudioCodecOf', 'transcodeAudioCodecPicks', 'canTranscodeAudioCodecAway', 'keptAudioCodecs', 'applyTranscodeAudioCodecs'],
    'source/utils/seerrMissingCollection.bs': null,
    'source/utils/watchPartyPick.bs': null,
    'source/utils/cinemaIntros.bs': null,
    'source/utils/settingsIcons.bs': null,
    'source/utils/episodeBrowser.bs': null,
    'source/utils/episodeLabels.bs': null,
    'source/utils/rewatch.bs': null,
    'source/utils/animeMarkers.bs': null,
    'source/utils/settingsMetrics.bs': null,
    'source/utils/ratingSourceList.bs': null,
    'source/utils/homeRowGroups.bs': null,
    'source/utils/searchGroups.bs': null,
    'source/utils/mediaDedup.bs': null,
    'components/search/SearchRow.bs': ['dedupeCopies'],
    'source/utils/SeerrUtils.bs': ['SeerrEscapeJsonString', 'SeerrJsonFromPairs', 'SeerrFormatJson', 'SeerrFormatJsonValue', 'SeerrStreamingRegion', 'SeerrDiscoverRegion', 'SeerrRegion', 'SeerrStreamingProviders', 'SeerrRequestDownloadSummary', 'SeerrDownloadEntryState', 'SeerrDownloadStateRank', 'SeerrParseTimeLeft', 'SeerrTimeLeftText', 'SeerrDownloadLabel', 'SeerrDownloadLabelParts', 'SeerrDownloadStateWord', 'SeerrDownloadBarColor', 'SeerrDownloadSizeText', 'SeerrByteUnit', 'SeerrScaleBytes', 'SeerrQueueHasWork', 'SeerrDownloadKey', 'SeerrIsNumber', 'isValidStringValue', 'IsSeerrSeriesPart', 'SeerrDownloadIsStuck', 'SeerrArrEntryKey', 'SeerrArrGoneFromQueue', 'SeerrArrQueueHasTitle', 'SeerrArrFlagIs', 'SeerrArrQueueForSeasons', 'SeerrArrNotFoundYet', 'SeerrRequestNotFoundYet', 'SeerrArrReason', 'SeerrArrHealthy', 'SeerrArrServiceName', 'SeerrArrQueuePath', 'SeerrArrRemovePath', 'SeerrIdText', 'SeerrLower', 'SeerrArrQueuePathForDetails', 'SeerrDetailDownload', 'SeerrMediaNotFoundYet', 'SeerrReplaceableDownload', 'GetSeerrDisplayName', 'HasSeerrPermission', 'CanManageRequests', 'IsItemAvailable', 'IsItemBlacklisted', 'IsItemNsfw', 'seerrBlocksNsfw', 'GetSeerrGlobalConfig'],
    'source/utils/libraryOrder.bs': null,
    'source/utils/detailSectionLayout.bs': null,
    'source/utils/originalTitle.bs': null,
    'source/utils/kidsMode.bs': null,
    'source/utils/mediaDescription.bs': null,
    'source/utils/trackLabels.bs': null,
    'source/utils/fileFacts.bs': null,
    'components/personCreditsHost.bs': ['formatPersonDate', 'personAge'],
    'source/utils/detailImages.bs': null,
    'components/details/SpotlightCards.bs': ['spotlightBuilderSimilarCard', 'spotlightBuilderSeerrDetailsCard', 'spotlightSeerrFactsSubtitle', 'spotlightCountLabel', 'spotlightJoinSubtitle', 'spotlightLandscapeImageUrl', 'spotlightFirstLandscapeUrl', 'spotlightEpisodeSeason', 'spotlightEpisodeOrder', 'spotlightEpisodeFirst', 'spotlightBuilderPersonBackdrops', 'spotlightFirstUnused', 'spotlightBackdropOnlyUrl', 'spotlightExtraSections'],
    'source/utils/extraKinds.bs': null,
    'source/utils/playbackFacts.bs': null,
    'source/utils/mediaBadges.bs': null,
    'source/utils/themeChrome.bs': null,
    'source/utils/themeSpec.bs': null,
    'source/utils/screenLayout.bs': null,
    'source/api/ThemeStore.bs': null,
    'source/utils/librarySorts.bs': null,
    'source/utils/libraryGroupBy.bs': null,
    'source/utils/libraryCard.bs': null,
    'source/utils/libraryPreview.bs': null,
    'source/utils/homeRowTypes.bs': null,
    'source/utils/homeCards.bs': null,
    'source/utils/calendarEntries.bs': null,
    'source/utils/incompleteRecordings.bs': null,
    'source/utils/favoriteTabs.bs': null,
    'source/utils/homePreview.bs': null,
    'source/utils/remoteSubtitles.bs': null,
    'source/utils/quickConnectUrl.bs': null,
    'source/utils/playlistSortFilter.bs': null,
    'source/utils/collectionSort.bs': null,
    'source/utils/personCredits.bs': null,
    'source/utils/accessSchedule.bs': null,
    'source/utils/musicCategories.bs': null,
    'source/utils/moonbaseInstall.bs': null,
    'source/utils/watchPartyModel.bs': null,
    'source/utils/recentRows.bs': null,
    'source/utils/homeCache.bs': null,
    'components/settings/SettingsLivePreview.bs': ['headerLayout', 'navbarButtons', 'librariesIndividually', 'inLibraryOrder', 'optionRange', 'optionsFit', 'playerMoment', 'drawsHomeRows', 'sampleReleaseShows', 'sampleRelease', 'seerrStyleOf', 'homeBlur', 'followerTarget', 'withDetailDates'],
    'components/settings/SettingsPlayerPreview.bs': ['arrangedOsdButtons', 'osdTimeText', 'clockAt', 'subtitleBottom', 'seekBarY', 'timeRowShows', 'promptAt', 'segmentSpan', 'scrubPauses'],
    'components/calendar/calendarHost.bs': ['calendarUsePrefs'],
    'components/settings/settingsEditors.bs': ['editorArrangement'],
    'components/settings/settings.bs': ['settingPath', 'previewSceneTable', 'themeColorsOver'],
    'components/settings/settingsStyle.bs': ['settingsLook', 'settingsTitleGlow', 'settingsArgb', 'settingsColor', 'settingsTint', 'settingsImages'],
    'components/setup/SetupNavbarPreview.bs': ['previewMarkedButton'],
    'components/details/stage/StageChipRow.bs': ['columnShares'],
    'components/details/QuickLookItemDetails.bs': ['buttonCap'],
    'source/utils/detailActions.bs': ['snapRating', 'starLabel', 'markedRatingIndex', 'ratingRequest'],
    'source/utils/playbackOverlay.bs': null,
    'source/utils/subtitleStyle.bs': null,
    'components/music/musicCategoryHost.bs': ['landingCell', 'enteredCell'],
    'components/extras/collectionLookup.bs': ['findParents', 'namedCollection', 'namedFirst', 'membership', 'collectionPage'],
    'components/extras/LoadExtrasTask.bs': ['personRoleIn', 'sortedFeatures', 'featureComesFirst'],
    'components/details/detailScreenHost.bs': ['pageScrollTo'],
    'components/details/detailTrackHost.bs': ['SetUpVideoOptions', 'SetUpAudioOptions', 'detailSubtitlePick', 'detailServerSubtitleIndex', 'audioOrdinal', 'audioStreamPosition'],
    'source/enums/VideoType.bs': null,
    'source/enums/MediaStreamType.bs': null,
    'source/enums/PlaybackMethod.bs': null,
    'source/enums/MediaPlaybackState.bs': null,
    'source/enums/SubtitleSelection.bs': null,
    'source/enums/ItemType.bs': null,
    'source/enums/PosterLoadStatus.bs': null,
    'source/MainEventHandlers.bs': ['isLiveTvChannel'],
    'source/utils/embyFeatures.bs': null,
    'components/embyPreview/EmbyPreviewTask.bs': ['loadPreviewData'],
    'components/PlaystateTask.bs': ['closeEmbyPlayback', 'closeUnstartedLiveStream'],
    'components/captionTask.bs': ['trackAddress'],
    'components/ItemGrid/LoadVideoContentTask.bs': ['playbackResourceURL', 'resolvePlaybackURL', 'playbackPort', 'normalizedPlaybackPort', 'playbackUsesServerAuth', 'isHTTPStream', 'getTranscodeReasons', 'addVideoContentURL', 'addSourceCodecs', 'streamDetails', 'joinedDetails', 'shouldBurnInSubtitle', 'transcodeCopiesVideo', 'audioPlaysDirect', 'containersOverlap', 'liveDirectStreamFormat'],
    'components/ItemGrid/LoadItemsTask2.bs': ['getTargetImageURL', 'getTargetServerUrl', 'isUsingRemoteServer'],
    'source/api/userauth.bs': ['passwordLoginRequest', 'validPasswordLogin', 'passwordLoginError', 'signInRefusedMessage', 'AuthenticateViaQuickConnect', 'sessionLoginOf'],
    'source/utils/config.bs': ['current_user_id', 'get_user_setting', 'settingOr', 'getSavedUsers', 'savedUserFirst', 'findConfigTreeKey'],
    'source/utils/misc.bs': ['normalizeDetailScreenStyleToken', 'coreFocusColor', 'focusColorIn', 'formatSceneGraphColor', 'normalizeSceneGraphColorString', 'sessionNow', 'sharedLooks', 'storeSession', 'serverIdentityNow', 'reusableOnTask', 'onTaskThread', 'startupPrefetchAnswer', 'isLocalhost', 'isSupportedMediaServer', 'isSiloSystemInfo', 'urlCandidates', 'isValid', 'isAllValid', 'isStringEqual', 'isChainValid', 'chainLookupReturn', 'chainLookup', 'isValidAndNotEmpty', 'serverVersionMeetsMinimumRequirements', 'playlistRenumbersAfterDelete', 'toString', 'isSeerrFilterRow', 'getHomeBackdropBlurAmount', 'getHomeBackdropStyle', 'inArray', 'guidKey', 'isString', 'toBoolean', 'leftPad', 'secondsToHuman', 'isServerDate', 'releaseDay', 'ratingIntervalsFor', 'stableSorted', 'arrangeByStoredOrder', 'collectionPlaylist', 'collectionGroups', 'collectionLabel', 'itemCountText', 'nearsCollectionEnd', 'collectionPeople', 'shuffleArray', 'mediaTypeBadgeKind', 'showsMediaTypeBadges', 'getFormattedRuntime', 'roundNumber'],
    'source/ShowScenes.bs': ['ServerVersionCheck', 'startDetailExtras', 'isSeerrCastMember'],
    'source/utils/multiserver.bs': ['buildURLForSession', 'buildImageURLForServer', 'librariesByServer', 'oneAccountPerServer', 'accountForServer'],
    'source/utils/detailsBackdropCycle.bs': ['backdropCycleUrls', 'backdropCycleOrder'],
    'source/api/Items.bs': ['ItemMetaData', 'playbackDeviceProfile', 'asksForServerStream', 'asksToEncodeVideo', 'audioQualityLabel'],
    'components/video/VideoPlayerView.bs': ['startEmbyPreview', 'nextTranscodeStep', 'retryAction', 'retryFrom', 'streamSummary', 'liveFallbackMethod', 'liveReResolveRequest', 'rewindStartupStall', 'liveHoldback', 'noteLivePoint', 'liveReconnectingLabel', 'rokuAudioTrack', 'nearsEnd'],
    'components/manager/QueueManager.bs': ['getCurrentItem', 'getItemByIndex', 'setTopStartingPoint'],
    'components/itemMenu/ItemMenuTask.bs': ['playlistRenumbered'],
    'components/home/homeRowStack.bs': ['blurMatchingLoadWidth'],
    'components/home/HomeItem.bs': ['onPosterLoadStatusChanged', 'retryPoster', 'fitPosterMask'],
    'components/home/HomeRows.bs': ['toNormalizedString', 'seerrCardKey'],
    'components/home/CarouselPanel.bs': ['outsideCard', 'panelKey'],
    'components/tasks/FetchRatingsTask.bs': ['ratingsCacheKey'],
    'components/tasks/MultiServerTask.bs': ['withSortFields', 'withField'],
    'components/home/LoadItemsTask.bs': ['isPlaylistOrder', 'playableMembers', 'normalizeLatestItems', 'oneCardPerSeries', 'seriesCardForLatestItem', 'mergedLatest', 'addedLater', 'latestAddedKey', 'attachSeriesUserData', 'firstItems', 'providerKeys', 'indexByProviderIds', 'getBoolSetting', 'getStringSetting', 'appendRadarrCalendar', 'radarrRowRelease', 'appendSonarrCalendar', 'sonarrRowPicks', 'sonarrEpisodeCode', 'calendarSubtitle', 'sortByCalendarDate', 'rowSortByParam', 'rowSortOrderParam', 'seerrPageCount'],
    'components/home/MediaBarTask.bs': ['pickSlides', 'appendCopy', 'followedFirst', 'isFollowedSeries', 'seriesIdOf', 'seriesIdsOf', 'swapInSeries', 'keepSlide', 'filterAndDedupeItems', 'dedupeKeys', 'externalSlideItem', 'addExternalDetails', 'applyExternalDetails', 'filterItemsByExcludedGenres'],
    'source/api/Image.bs': ['ImageURL', 'metadataPosterURL', 'chapterImageURL', 'getBlurredImageURL', 'itemBackdropUrl', 'homeBackdropUrl'],
    'components/account/AccountDialog.bs': ['accountImageURL'],
    'components/config/SigninScene.bs': ['showsQuickConnect'],
    'source/utils/parsedUrl.bs': ['ParsedUrl', '__ParsedUrl_ToString'],
    'source/utils/plexUrls.bs': null,
    'source/api/plex/PlexMapper.bs': null,
    'source/api/baserequest.bs': ['plexServerURL', 'plexAnswer', 'plexAnswered', 'plexAnswerText', 'buildParams', 'buildServerURL', 'buildURL', 'buildURLForServer', 'buildAuthHeader', 'buildAuthHeaderForServer', 'APIRequest', 'APIRequestForServer', 'authRequest', 'authRequestForServer', 'setCertificateAuthority', 'getJson', 'noteAccessRefused', 'noteRefusalIn', 'postPlaybackInfo', 'requestCanceled'],
};
let source = 'namespace bslib\n' + bslib.source + '\nend namespace\n' + await readFile('source/enums/String.bs', 'utf8');
for (const [file, names] of Object.entries(selections)) {
    const text = (await readFile(file, 'utf8')).replaceAll('CreateObject("roUrlTransfer")', 'testUrlTransfer()');
    if (names === null) {
        source += '\n' + text;
    } else {
        for (const name of names) {
            const match = text.match(new RegExp(`^(?:function|sub) ${name}\\([^]*?^end (?:function|sub)`, 'mi'));
            assert.ok(match, `Missing production function ${name}`);
            source += '\n' + match[0];
        }
    }
}
source += '\n' + (await readFile('source/ShowScenes.bs', 'utf8')).match(/^const minimumServerVersion = .+$/m)[0];
source += '\n' + (await readFile('components/details/QuickLookItemDetails.bs', 'utf8')).match(/^const QL_MAX_BUTTONS = .+$/m)[0];
source += '\n' + (await readFile('components/settings/SettingsPlayerPreview.bs', 'utf8')).match(/^const \w+ = .+$/gm).join('\n');
source += '\n' + (await readFile('source/api/EmbyConnect.bs', 'utf8')).replace(/^import .*$/gm, '').replace(/    function Request\([^]*?    end function/, await readFile('test/emby-connect-transport.bs', 'utf8'));
source += '\n' + await readFile('test/emby-connect.bs', 'utf8');
source += '\n' + await readFile('test/emby-features.bs', 'utf8');
source += '\n' + await readFile('test/emby-media-routes.bs', 'utf8');
source += '\n' + await readFile('test/emby-details.bs', 'utf8');
source += '\n' + await readFile('test/server-compatibility.bs', 'utf8');
source += '\n' + await readFile('test/review-regressions.bs', 'utf8');
source += '\n' + await readFile('test/accent-folding.bs', 'utf8');
source += '\n' + await readFile('test/kids-mode.bs', 'utf8');
source += '\n' + await readFile('test/fallback-font.bs', 'utf8');
source += '\n' + await readFile('test/quick-connect-url.bs', 'utf8');
source += '\n' + await readFile('test/sign-in-refused.bs', 'utf8');
source += '\n' + await readFile('test/saved-users.bs', 'utf8');
source += '\n' + await readFile('test/access-schedule.bs', 'utf8');
source += '\n' + await readFile('test/log-redaction.bs', 'utf8');
source += '\n' + await readFile('test/youtube-trailer.bs', 'utf8');
source += '\n' + await readFile('test/playback-fallback.bs', 'utf8');
source += '\n' + await readFile('test/home-backdrop-blur.bs', 'utf8');
source += '\n' + await readFile('test/home-backdrop-style.bs', 'utf8');
source += '\n' + await readFile('test/home-poster-retry.bs', 'utf8');
source += '\n' + await readFile('test/subtitle-burn-in.bs', 'utf8');
source += '\n' + await readFile('test/seasonal-row.bs', 'utf8');
source += '\n' + await readFile('test/after-hours.bs', 'utf8');
source += '\n' + await readFile('test/live-recovery.bs', 'utf8');
source += '\n' + await readFile('test/caption-download.bs', 'utf8');
source += '\n' + await readFile('test/subtitle-profiles.bs', 'utf8');
source += '\n' + (await readFile('components/extras/collectionLookup.bs', 'utf8')).match(/^const MAX_COLLECTIONS = .+$/m)[0];
source += '\n' + (await readFile('source/utils/misc.bs', 'utf8')).match(/^const COLLECTION_NEAR_END = .+$/m)[0];
source += '\n' + (await readFile('components/video/VideoPlayerView.bs', 'utf8')).match(/^const END_WATCH_SECONDS = .+$/m)[0];
source += '\n' + (await readFile('components/home/LoadItemsTask.bs', 'utf8')).match(/^const LATEST_MEDIA_LIMIT = .+$/m)[0];
source += '\n' + await readFile('test/recent-rows.bs', 'utf8');
source += '\n' + await readFile('test/collection-lookup.bs', 'utf8');
source += '\n' + await readFile('test/seerr-missing-collection.bs', 'utf8');
source += '\n' + await readFile('test/seerr-json.bs', 'utf8');
source += '\n' + await readFile('test/collection-row.bs', 'utf8');
source += '\n' + await readFile('test/external-rows.bs', 'utf8');
source += '\n' + await readFile('test/library-order.bs', 'utf8');
source += '\n' + await readFile('test/detail-sections.bs', 'utf8');
source += '\n' + await readFile('test/details-backdrop-cycle.bs', 'utf8');
source += '\n' + await readFile('test/rating-sources.bs', 'utf8');
source += '\n' + await readFile('test/home-row-groups.bs', 'utf8');
source += '\n' + await readFile('test/home-reload-settings.bs', 'utf8');
source += '\n' + await readFile('test/row-sort-settings.bs', 'utf8');
source += '\n' + await readFile('test/search-groups.bs', 'utf8');
source += '\n' + await readFile('test/settings-metrics.bs', 'utf8');
source += '\n' + await readFile('test/library-filters.bs', 'utf8');
source += '\n' + await readFile('test/library-group-by.bs', 'utf8');
source += '\n' + await readFile('test/library-sorts.bs', 'utf8');
source += '\n' + await readFile('test/item-menu.bs', 'utf8');
const nouveauLayoutFile = await readFile('source/utils/nouveauLayout.bs', 'utf8');
source += '\nnamespace nouveauLayout\n';
for (const name of ['SeasonOf', 'SeasonPage', 'ShowsSeasonTabs']) {
    source += '\n' + nouveauLayoutFile.match(new RegExp(`^    function ${name}\\([^]*?^    end function`, 'm'))[0];
}
source += '\nend namespace\n' + await readFile('test/season-page.bs', 'utf8');
source += '\n' + await readFile('test/episode-browser.bs', 'utf8');
source += '\n' + await readFile('test/anime-markers.bs', 'utf8');
// The rest of the poster labels reach for the server and the session
const posterLabelsFile = await readFile('source/utils/posterLabels.bs', 'utf8');
source += '\nnamespace posterLabels\n' + posterLabelsFile.match(/^    const .+$/gm).join('\n') + '\n';
for (const name of ['Context', 'WordSet', 'ItemIdOf', 'Shown', 'Entry', 'Look', 'WithAnimePill', 'SizeFactor', 'Colors', 'ParseHex', 'Luminance', 'Tint']) {
    const match = posterLabelsFile.match(new RegExp(`^    function ${name}\\([^]*?^    end function`, 'm'));
    assert.ok(match, `Missing posterLabels.${name}`);
    source += '\n' + match[0];
}
source += '\nend namespace\n';
source += '\n' + await readFile('test/poster-labels.bs', 'utf8');
source += '\n' + await readFile('test/home-cache.bs', 'utf8');
source += '\n' + await readFile('test/transcode-audio.bs', 'utf8');
source += '\n' + await readFile('test/person-role.bs', 'utf8');
source += '\n' + await readFile('test/seerr-person.bs', 'utf8');
source += '\n' + (await readFile('source/utils/seerrDetailItem.bs', 'utf8')).replace(/^import .*$/gm, '');
source += '\n' + await readFile('test/seerr-detail-item.bs', 'utf8');
source += '\n' + await readFile('test/early-intros.bs', 'utf8');
// The card rule, without the series lookup and the registry writes, which reach for the server
const parentalControlsFile = await readFile('source/utils/parentalControls.bs', 'utf8');
const blockedContentFile = await readFile('source/utils/blockedContent.bs', 'utf8');
for (const [file, space, names] of [[parentalControlsFile, 'parentalControls', ['readEntry', 'activeScope', 'BlockedRatings', 'ActiveFilter', 'IsRatingBlocked', 'BlockedSeriesIds']], [blockedContentFile, 'blockedContent', ['jsonOf', 'ownRating', 'seriesRatings', 'IsBlockedNow', 'CardToShow']]]) {
    source += `\n${file.match(/^const \w+ = .+$/gm).join('\n')}\nnamespace ${space}\n`;
    for (const name of names) {
        const match = file.match(new RegExp(`^    function ${name}\\([^]*?^    end function`, 'm'));
        assert.ok(match, `Missing ${space}.${name}`);
        source += '\n' + match[0];
    }
    source += '\nend namespace\n';
}
source += '\n' + await readFile('test/detail-card.bs', 'utf8');
// The rest of the picker reads the session and the scene
const screenPickerFile = await readFile('source/utils/screenPicker.bs', 'utf8');
source += '\nnamespace screenPicker\n' + screenPickerFile.match(/^    const (?:TITLE|MARQUEE)_KINDS = .+$/gm).join('\n') + '\n';
for (const name of ['Pick', 'SeerrKind', 'IsTitleKind', 'HasTree', 'TreeKey', 'StampTrees']) {
    source += '\n' + screenPickerFile.match(new RegExp(`^    function ${name}\\([^]*?^    end function`, 'm'))[0];
}
source += '\nend namespace\n' + await readFile('test/screen-picker.bs', 'utf8');
assert.match(await readFile('source/utils/seerrDetailItem.bs', 'utf8'), /function Person\([^]*?_seerrPerson: true/, 'A Seerr title\'s cast is marked as it\'s read');
source += '\n' + await readFile('test/episode-cast.bs', 'utf8');
// The rest of the Plex playback rules reach for the server
const plexPlaybackFile = await readFile('source/api/plex/PlexPlayback.bs', 'utf8');
source += '\n' + plexPlaybackFile.match(/^const PLEX_\w+ = .+$/gm).join('\n') + '\nnamespace plexPlayback\n';
// PlaybackInfo is here for a play Plex turns down, which ends before any session is kept
for (const name of ['Names', 'HlsAudio', 'Limitation', 'HlsProfile', 'ClientProfile', 'Decide', 'ReadsFromFile', 'NewSession', 'PlaybackInfo', 'StreamAt', 'Selected', 'IndexOf']) {
    const match = plexPlaybackFile.match(new RegExp(`^    function ${name}\\([^]*?^    end function`, 'm'));
    assert.ok(match, `Missing plexPlayback.${name}`);
    source += '\n' + match[0].replaceAll('plexHttp.Container(', 'testPlexContainer(').replaceAll('plexHttp.Send(', 'testPlexSend(').replaceAll('plexHttp.Identity()', '{}').replaceAll('PLEX_PLAYBACK_TIMEOUT_MS', '0');
}
source += '\nend namespace\n';
source += '\n' + await readFile('test/plex-mapper.bs', 'utf8');
// The rest of plex.tv goes to the network
const plexTvFile = await readFile('source/api/plexTv.bs', 'utf8');
source += '\n' + plexTvFile.match(/^const PLEX_PORT = .+$/m)[0] + '\nnamespace plexTv\n';
for (const name of ['ConnectionRank', 'ServerFromResource', 'Settled', 'MachineIdOf', 'AddressCandidates']) {
    const match = plexTvFile.match(new RegExp(`^    function ${name}\\([^]*?^    end function`, 'm'));
    assert.ok(match, `Missing plexTv.${name}`);
    source += '\n' + match[0];
}
source += '\nend namespace\n';
const plexServersFile = await readFile('source/utils/plexServers.bs', 'utf8');
source += '\n' + plexServersFile.match(/^const PLEX_SERVERS_SECTION = .+$/m)[0] + '\nnamespace plexServers\n';
for (const name of ['Find', 'HasAddress', 'MachineIdAt']) {
    source += '\n' + plexServersFile.match(new RegExp(`^    function ${name}\\([^]*?^    end function`, 'm'))[0];
}
source += '\nend namespace\n';
source += '\n' + await readFile('test/plex-tv.bs', 'utf8');
// The Plex bridge's library answers, with Plex itself scripted
const plexItemsFile = (await readFile('source/api/plex/PlexItems.bs', 'utf8')).replace(/^import .*$/gm, '');
assert.ok(plexItemsFile.includes('plexHttp.Container('), 'The Plex library reads go where the tests expect');
source += '\n' + plexItemsFile.replaceAll('plexHttp.Container(', 'testPlexContainer(').replaceAll('plexHttp.Send(', 'testPlexSend(');
const plexBridgeFile = await readFile('source/api/plex/PlexBridge.bs', 'utf8');
source += '\nnamespace plexBridge\n';
for (const name of ['Ok', 'NoContent', 'Unsupported', 'Missing', 'Users', 'SaveConfiguration']) {
    const match = plexBridgeFile.match(new RegExp(`^    function ${name}\\([^]*?^    end function`, 'm'));
    assert.ok(match, `Missing plexBridge.${name}`);
    source += '\n' + match[0].replaceAll('plexHttp.Send(', 'testPlexSend(');
}
source += '\nend namespace\n' + await readFile('test/plex-bridge.bs', 'utf8');
source += '\n' + (await readFile('source/utils/liveTvGuide.bs', 'utf8')).replace(/^import .*$/gm, '');
source += '\n' + await readFile('test/live-tv-guide.bs', 'utf8');
source += '\n' + (await readFile('source/utils/recordAiring.bs', 'utf8')).replace(/^import .*$/gm, '');
source += '\n' + await readFile('test/record-airing.bs', 'utf8');
for (const [file, test] of [['source/utils/heldSeek.bs', 'test/held-seek.bs'], ['source/utils/secondarySubtitle.bs', 'test/secondary-subtitle.bs'], ['source/utils/liveWindow.bs', 'test/live-window.bs'], ['source/utils/subtitleText.bs', 'test/subtitle-text.bs'], ['source/utils/osdControls.bs', 'test/osd-controls.bs'], ['source/utils/avatarPack.bs', 'test/avatar-pack.bs'], ['source/utils/setupWizardGate.bs', 'test/setup-wizard-gate.bs'], ['source/utils/marqueeRules.bs', 'test/marquee-rules.bs'], ['source/utils/audioOffset.bs', 'test/audio-offset.bs']]) {
    source += '\n' + (await readFile(file, 'utf8')).replace(/^import .*$/gm, '') + '\n' + await readFile(test, 'utf8');
}
source += '\n' + await readFile('test/server-date.bs', 'utf8');
source += '\n' + await readFile('test/special-features.bs', 'utf8');
source += '\n' + await readFile('test/spotlight-episodes.bs', 'utf8');
const buttonRules = await readFile('source/utils/detailButtons.bs', 'utf8');
source += '\nnamespace detailButtons\n' + buttonRules.match(/^    function keptIndex\([^]*?^    end function/m)[0] + '\nend namespace\n';
// The rest of the Minimalist rules reach for the server and the session, which these tests don't have
const minimalistRulesFile = await readFile('source/utils/minimalistRules.bs', 'utf8');
source += '\n' + minimalistRulesFile.match(/^const MINIMALIST_(?:TYPES|EPISODE_TYPES) = .+$/gm).join('\n') + '\nnamespace minimalistRules\n';
for (const name of ['Draws', 'ShowsEpisodes', 'ShowsExtrasButton']) {
    const match = minimalistRulesFile.match(new RegExp(`^    function ${name}\\([^]*?^    end function`, 'm'));
    assert.ok(match, `Missing minimalistRules.${name}`);
    source += '\n' + match[0];
}
source += '\nend namespace\n';
source += '\n' + await readFile('test/minimalist-extras.bs', 'utf8');
const settingsSyncFile = await readFile('source/utils/settingsSync.bs', 'utf8');
source += '\nnamespace settingsSync\n' + settingsSyncFile.match(/^    const .+$/gm).join('\n') + '\n';
for (const name of ['SubtitleModes', 'FavoritesSortFields', 'MediaBarSource', 'NavStyle', 'NavbarPosition', 'SyncedDetailStyle', 'PluginToRoku', 'RokuToPlugin', 'ImageTypeName', 'EncodeRowImageTypes', 'RowImageTypeKeys', 'DecodeRowImageTypes', 'ProfileNames', 'NormalizeProfile', 'ActiveProfile', 'ProfileTitle', 'ProfilePath', 'ResolvedPath', 'ResetPath', 'ProfilePush', 'ProfileBody', 'DeleteProfile', 'SiloSectionIn', 'SiloSectionOut', 'WithCombinedFavorites', 'ApplyHomeSections', 'PickedRowFromSection', 'SliderRowFromSection', 'IsSameServer', 'IsActiveServerRow', 'OtherServerKeys', 'WithoutSectionTail', 'WithoutTrailingSlash', 'ToBooleanValue', 'VisualThemeId', 'VisualThemeName', 'GetMappings', 'FindMappingByRokuKey', 'StoredValue', 'IsSyncEnabled', 'PreparePush', 'LayoutKeys', 'LayoutChanges', 'LayoutValue', 'LayoutSnapshot', 'HeldSnapshot', 'HandSetColors', 'LayoutPush', 'TreesDrawn', 'TreeOffers']) {
    source += '\n' + settingsSyncFile.match(new RegExp(`^    function ${name}\\([^]*?^    end function`, 'm'))[0];
}
for (const name of ['ShowPickedTheme', 'SeedDescriptionSwitches', 'HoldNewTrees']) {
    source += '\n' + settingsSyncFile.match(new RegExp(`^    sub ${name}\\([^]*?^    end sub`, 'm'))[0];
}
source += '\nend namespace\n';
source += '\n' + await readFile('test/settings-sync-values.bs', 'utf8');
// The shared theme fixtures and the built in themes, handed to the theme test as text since it can't read files
const brsString = (text) => '"' + text.replaceAll('"', '""') + '"';
const brsThemeTable = (name, entries) => `\nfunction ${name}() as object\n    return {\n${entries.map(([key, text]) => `        ${brsString(key)}: ${brsString(JSON.stringify(JSON.parse(text)))}`).join(',\n')}\n    }\nend function\n`;
const themeFixtureEntries = [];
for (const folder of ['good', 'warn']) {
    const dir = `test/fixtures/themes/${folder}`;
    const names = await readdir(dir);
    for (const name of names.filter((file) => file.endsWith('.theme.json')).sort()) themeFixtureEntries.push([`${folder}/${name}`, await readFile(`${dir}/${name}`, 'utf8')]);
}
source += brsThemeTable('themeFixtures', themeFixtureEntries);
// Each tree the theme rules refuse, with the field it names
const badScreenEntries = [];
for (const name of (await readdir('test/fixtures/themes/bad')).filter((file) => file.startsWith('screens_') && file.endsWith('.theme.json')).sort()) {
    const expected = JSON.parse(await readFile(`test/fixtures/themes/bad/${name.replace(/\.theme\.json$/, '.expect.json')}`, 'utf8'));
    badScreenEntries.push([name, JSON.stringify({ theme: JSON.parse(await readFile(`test/fixtures/themes/bad/${name}`, 'utf8')), field: expected.field })]);
}
source += brsThemeTable('badScreenFixtures', badScreenEntries);
// The other bad fixtures, except the oversized one, which only a validator measures
const badThemeEntries = [];
for (const name of (await readdir('test/fixtures/themes/bad')).filter((file) => !file.startsWith('screens_') && file.endsWith('.theme.json') && file !== 'oversized.theme.json').sort()) {
    badThemeEntries.push([name.replace(/\.theme\.json$/, ''), await readFile(`test/fixtures/themes/bad/${name}`, 'utf8')]);
}
source += brsThemeTable('badThemeFixtures', badThemeEntries);
const builtInThemeEntries = [];
for (const name of (await readdir('settings/themes')).filter((file) => file.endsWith('.json')).sort()) builtInThemeEntries.push([name.replace(/\.json$/, ''), await readFile(`settings/themes/${name}`, 'utf8')]);
source += brsThemeTable('builtInThemeFiles', builtInThemeEntries);
// The production catalog resolver, with only its file and network calls swapped out
const registrySource = await readFile('source/utils/themeRegistry.bs', 'utf8');
source += '\nnamespace themeRegistry';
for (const name of ['IsBuiltIn', 'GetThemeById', 'CachePath', 'SaveCatalogTheme']) {
    source += '\n' + registrySource.match(new RegExp(`^    (?:function|sub) ${name}\\([^]*?^    end (?:function|sub)`, 'm'))[0]
        .replaceAll('ReadAsciiFile(', 'readCatalogFixture(')
        .replaceAll('WriteAsciiFile(', 'writeCatalogFixture(')
        .replaceAll('moonfinPlugin.GetTheme(id)', 'm.fixtureServerTheme')
        .replaceAll('themeStore.GetIndex()', 'm.fixtureThemeIndex')
        .replaceAll('themeStore.GetTheme(entry.file)', 'm.fixtureTheme');
}
source += '\nend namespace\n';
source += '\n' + await readFile('test/theme-spec.bs', 'utf8');
source += '\n' + await readFile('test/screen-layout.bs', 'utf8');
// A theme's layout, with the settings it reaches as settings.json offers them and the theme drawing the session can preview
const themeApplyFile = await readFile('source/utils/themeApply.bs', 'utf8');
source += '\nnamespace themeApply\n';
for (const name of ['TokenMappings', 'DirectTokens', 'WriteTheme', 'Revision', 'Store', 'NavColorCycleJson']) {
    const match = themeApplyFile.match(new RegExp(`^    (?:function|sub) ${name}\\([^]*?^    end (?:function|sub)`, 'm'));
    assert.ok(match, `Missing themeApply.${name}`);
    source += '\n' + match[0];
}
source += '\nend namespace\n';
const layoutKeysSource = settingsSyncFile.match(/function LayoutKeys\(\)[^\]]*\]/)[0];
const layoutRokuKeys = new Set([...settingsSyncFile.matchAll(/pluginKey: "(\w+)", rokuKey: "([\w.]+)"/g)].filter(([, pluginKey]) => layoutKeysSource.includes(`"${pluginKey}"`)).map(([, , rokuKey]) => rokuKey));
const layoutItems = [];
const collectLayoutItems = (items) => {
    for (const item of items ?? []) {
        if (layoutRokuKeys.has(item.settingName)) layoutItems.push({ settingName: item.settingName, title: item.title, options: item.options });
        collectLayoutItems(item.children);
    }
};
collectLayoutItems(JSON.parse(await readFile('settings/settings.json', 'utf8')));
assert.equal(layoutItems.length, layoutRokuKeys.size, 'Every layout setting Roku maps is in settings.json');
source += `\nfunction layoutSettingsTree() as object\n    return ParseJson(${brsString(JSON.stringify(layoutItems))})\nend function\n`;
source += '\n' + await readFile('test/theme-layout.bs', 'utf8');
source += '\n' + await readFile('test/home-cards.bs', 'utf8');
source += '\n' + await readFile('test/home-row-types.bs', 'utf8');
// Home's rows in the settings preview, without Look, which reads the saved settings
const homeRowsPreviewFile = await readFile('source/utils/homeRowsPreview.bs', 'utf8');
source += '\nnamespace homeRowsPreview\n' + homeRowsPreviewFile.match(/^    const .+$/gm).join('\n') + '\n';
for (const name of ['Arrange', 'Merged', 'ListOf', 'WithRow', 'WithRecent', 'WithSample', 'RecentWithWatched', 'FocusIndex', 'Shows', 'ItemShows', 'SeerrMark', 'Laid', 'CardArt', 'FirstOf', 'CardText']) {
    const match = homeRowsPreviewFile.match(new RegExp(`^    function ${name}\\([^]*?^    end function`, 'm'));
    assert.ok(match, `Missing homeRowsPreview.${name}`);
    source += '\n' + match[0];
}
source += '\nend namespace\n';
source += '\n' + await readFile('test/home-rows-preview.bs', 'utf8');
// The preview stacks Home's rows with the room HomeRows keeps under them
const homeRowsRoom = await readFile('components/home/HomeRows.bs', 'utf8');
for (const [rowsName, previewName] of [['ROW_TITLE_BAND', 'TITLE_BAND'], ['CLASSIC_CAPTION_ROOM', 'CLASSIC_ROOM'], ['MODERN_CAPTION_ROOM', 'MODERN_ROOM'], ['MODERN_INFO_ROOM', 'MODERN_INFO_ROOM'], ['MODERN_RATINGS_ROOM', 'MODERN_RATINGS_ROOM']]) {
    assert.equal(homeRowsPreviewFile.match(new RegExp(`const ${previewName} = (\\d+)`))[1], homeRowsRoom.match(new RegExp(`^const ${rowsName} = (\\d+)`, 'm'))[1], `The preview's ${previewName} is HomeRows' ${rowsName}`);
}
source += '\n' + await readFile('test/calendar-entries.bs', 'utf8');
source += '\n' + await readFile('test/arr-calendar-rows.bs', 'utf8');
source += '\n' + await readFile('test/moonbase-install.bs', 'utf8');
source += '\n' + await readFile('test/watch-party.bs', 'utf8');
source += '\n' + (await readFile('source/utils/keyboardLayouts.bs', 'utf8')).replace(/^import .*$/gm, '');
source += '\n' + await readFile('test/keyboard-layouts.bs', 'utf8');
source += '\n' + await readFile('source/utils/profileCarousel.bs', 'utf8');
source += '\n' + await readFile('test/profile-carousel.bs', 'utf8');
source += '\n' + await readFile('test/settings-sync-profile.bs', 'utf8');
source += '\n' + await readFile('test/seasonal-effects.bs', 'utf8');
source += '\n' + await readFile('test/audio-track.bs', 'utf8');
source += '\n' + await readFile('test/audio-quality.bs', 'utf8');
source += '\n' + await readFile('test/subtitle-selection.bs', 'utf8');
source += '\n' + (await readFile('source/utils/trackMemory.bs', 'utf8')).replace(/^import .*$/gm, '');
source += '\n' + await readFile('test/track-memory.bs', 'utf8');
// The PIN decisions without the registry or the server
for (const [file, constants, space, names] of [
    ['source/utils/pinLockout.bs', /^const PIN_\w+ = .+$/gm, 'pinLockout', ['HashPin', 'IsPinShaped', 'Matches', 'RecordRemaining', 'RecordFailure', 'FormatWait', 'TooManyAttempts']],
    ['source/api/serverPin.bs', /^const SERVER_PIN_\w+ = .+$/gm, 'serverPin', ['VerifyVerdict', 'WriteVerdict', 'Locked', 'IsBoolean', 'ErrorIs']],
    ['source/utils/signInPin.bs', /^const SIGN_IN_\w+ = .+$/gm, 'signInPin', ['NoPin', 'RecordFrom', 'IsEnabled', 'Patched', 'Settled', 'VerifyHere', 'AfterStatus', 'AfterVerify', 'Refusal', 'AfterStore', 'Message', 'AccountKey', 'MarkForgotten', 'TakeForgottenUsername', 'NoteProvedSignIn', 'TakeProvedSignIn', 'TakeForgotten']]
]) {
    const text = await readFile(file, 'utf8');
    source += '\n' + text.match(constants).join('\n') + `\nnamespace ${space}\n`;
    for (const name of names) {
        const match = text.match(new RegExp(`^    (?:function|sub) ${name}\\([^]*?^    end (?:function|sub)`, 'm'));
        assert.ok(match, `Missing ${space}.${name}`);
        source += '\n' + match[0];
    }
    source += '\nend namespace\n';
}
source += '\n' + await readFile('test/sign-in-pin.bs', 'utf8');
source += '\n' + await readFile('test/file-facts.bs', 'utf8');
// The reason sentences alone, since ResolveDetails has a loop the test runner can't read
const directPlayReasonsFile = await readFile('source/utils/directPlayReasons.bs', 'utf8');
source += '\nnamespace directPlayReasons\n';
for (const name of ['BitrateKeys', 'Lower', 'Contains', 'Mbps', 'Format']) {
    const match = directPlayReasonsFile.match(new RegExp(`^    function ${name}\\([^]*?^    end function`, 'm'));
    assert.ok(match, `Missing directPlayReasons.${name}`);
    source += '\n' + match[0];
}
source += '\nend namespace\n';
source += '\n' + await readFile('test/playback-facts.bs', 'utf8');
source += '\n' + await readFile('test/favorite-tabs.bs', 'utf8');
source += '\n' + await readFile('test/home-preview.bs', 'utf8');
source += '\n' + await readFile('test/remote-subtitles.bs', 'utf8');
source += '\n' + await readFile('test/playlist-sort-filter.bs', 'utf8');
source += '\n' + await readFile('test/collection-sort.bs', 'utf8');
source += '\n' + await readFile('test/person-credits.bs', 'utf8');
source += '\n' + await readFile('test/spotlight-person.bs', 'utf8');
source += '\n' + await readFile('test/music-categories.bs', 'utf8');
source += '\n' + await readFile('test/incomplete-recordings.bs', 'utf8');
source += '\n' + (await readFile('source/utils/buttonLayout.bs', 'utf8')).replace(/^import .*$/gm, '');
source += '\n' + await readFile('test/settings-live-preview.bs', 'utf8');
const moonfinPluginFile = await readFile('source/api/MoonfinPlugin.bs', 'utf8');
source += '\nnamespace moonfinPlugin\n';
for (const name of ['InfoFromPing', 'WithUserToken', 'AreTmdbThumbsAvailable', 'AreTmdbReviewsSupported', 'AreTmdbDetailsSupported', 'GetTmdbId', 'TmdbThumbURL', 'StudioImageURL', 'IsEnabled', 'IncompleteRecordingsSupported', 'CanKeepAsComplete', 'ExtendedCompleteShowingsSupported', 'RecordingOwnersSupported', 'StopRecordingOwners', 'IsPluginInstalled', 'ParseBoolSetting', 'RatingsSetting', 'RatingsBool', 'IsRatingsEnabled', 'IsEpisodeRatingsEnabled']) {
    const match = moonfinPluginFile.match(new RegExp(`^    (?:function|sub) ${name}\\([^]*?^    end (?:function|sub)`, 'm'));
    assert.ok(match, `Missing moonfinPlugin.${name}`);
    source += '\n' + match[0];
}
source += '\nend namespace\n';
source += '\n' + (await readFile('source/api/recordingOwners.bs', 'utf8')).replace(/^import .*$/gm, '');
source += '\n' + await readFile('test/recording-owners.bs', 'utf8');
source += '\n' + await readFile('test/tmdb-thumbs.bs', 'utf8');
source += '\n' + await readFile('test/ratings-scope.bs', 'utf8');
const homeRowLayoutFile = await readFile('source/utils/homeRowLayout.bs', 'utf8');
source += '\n' + homeRowLayoutFile.replace(/^import .*$/gm, '');
// The merge sort alone, since the rest of the library scope asks the server
const libraryScopeFile = await readFile('source/utils/libraryScope.bs', 'utf8');
source += '\nnamespace libraryScope\n';
for (const name of ['Sorted', 'Before', 'SortSource', 'SortKey', 'PaddedNumbers', 'AsText']) {
    const match = libraryScopeFile.match(new RegExp(`^    function ${name}\\([^]*?^    end function`, 'm'));
    assert.ok(match, `Missing libraryScope.${name}`);
    source += '\n' + match[0];
}
source += '\nend namespace\n';
source += '\n' + await readFile('test/multi-server-sort.bs', 'utf8');
source += '\n' + await readFile('test/media-bar-external.bs', 'utf8');
source += '\n' + (await readFile('source/utils/mediaBarNewRelease.bs', 'utf8')).replace(/^import .*$/gm, '');
source += '\n' + await readFile('test/media-bar-new-release.bs', 'utf8');
source += '\n' + (await readFile('source/utils/mediaBarSavedSet.bs', 'utf8')).replace(/^import .*$/gm, '');
source += '\n' + await readFile('test/media-bar-saved-set.bs', 'utf8');
source += '\n' + (await readFile('source/utils/seerrSliders.bs', 'utf8')).replace(/^import .*$/gm, '');
source += '\n' + await readFile('test/seerr-sliders.bs', 'utf8');
source += '\n' + (await readFile('source/utils/SeerrUtils.bs', 'utf8')).match(/^const SEERR_(?:MEDIA|REQUEST|PERMISSION)_\w+ = .+$/gm).join('\n');
// The row rules alone, since opening a tile pushes a screen
const seerrHomeRowsFile = await readFile('source/utils/seerrHomeRows.bs', 'utf8');
source += '\nnamespace seerrHomeRows\n';
for (const name of ['DiscoverRowIds', 'Shortcuts', 'Kept', 'RequestedBy', 'ShowsRecentlyAdded']) {
    const match = seerrHomeRowsFile.match(new RegExp(`^    function ${name}\\([^]*?^    end function`, 'm'));
    assert.ok(match, `Missing seerrHomeRows.${name}`);
    source += '\n' + match[0];
}
source += '\nend namespace\n';
source += '\n' + await readFile('test/seerr-home-rows.bs', 'utf8');
source += '\n' + (await readFile('source/utils/seerrRequestRules.bs', 'utf8')).replace(/^import .*$/gm, '');
source += '\n' + await readFile('test/seerr-requests.bs', 'utf8');
source += '\n' + (await readFile('source/utils/messageMarkdown.bs', 'utf8')).replace(/^import .*$/gm, '');
source += '\n' + await readFile('test/tmdb-reviews.bs', 'utf8');
const achievementsModelFile = await readFile('source/utils/achievementsModel.bs', 'utf8');
source += '\nnamespace achievementsModel\n';
for (const name of [
    'IsObject', 'Field', 'AsInt', 'AsString', 'AsBool', 'AsSeconds', 'ScoreForRarity', 'Clamp', 'Ratio', 'MapList', 'ParseBadge', 'RarityRank', 'ParseUnlockToastSettings', 'AllowsRarity', 'FreshUnlocks',
    'SocialAvailable', 'SameUserId', 'ParseSocialUser', 'ParseFriendMedia', 'ParseFriend', 'ParseFriendsList', 'FindUser', 'IsFriend', 'IsPending', 'ParseSocialUsers', 'ParseSocialPrivacy', 'ApplySocialPrivacy',
    'ParseThread', 'ThreadIsPhoto', 'IdList', 'ParseConversation', 'IsGroupOwner', 'IsGroupAdmin', 'IsGroupMember', 'ParseMessage', 'ThreadHasNewFromOthers', 'SocialBadgeCount', 'DisplayNameFor'
]) {
    source += '\n' + achievementsModelFile.match(new RegExp(`^    function ${name}\\([^]*?^    end function`, 'm'))[0];
}
source += '\nend namespace\n';
source += '\n' + await readFile('test/achievement-unlocks.bs', 'utf8');
for (const file of ['source/api/silo/SiloSession.bs', 'source/api/silo/SiloMapper.bs', 'source/api/silo/SiloMediaSources.bs', 'source/api/silo/SiloImages.bs', 'source/api/silo/SiloAccount.bs', 'source/api/silo/SiloPager.bs', 'source/api/silo/SiloCatalog.bs', 'source/api/silo/SiloSectionTitles.bs', 'source/api/silo/SiloHome.bs', 'source/api/silo/SiloActions.bs', 'source/api/silo/SiloPlayback.bs', 'source/api/silo/SiloExtras.bs', 'source/api/silo/SiloSubtitleSync.bs', 'source/api/silo/SiloSeerr.bs', 'source/api/silo/SiloRouter.bs', 'source/api/silo/SiloWatchParty.bs', 'source/api/silo/SiloPlaybackControl.bs']) {
    let text = (await readFile(file, 'utf8')).replace(/^import .*$/gm, '');
    if (file.endsWith('SiloSeerr.bs')) {
        // The Remove call goes to a recorded fake, so the tests can check what is sent and how each answer is read
        const removeCall = 'answer = silo.Call(r.server, "/api/v2/requests/" + requestPath, { method: "DELETE"';
        assert.ok(text.includes(removeCall), 'The Silo Remove call is where the tests expect it');
        text = text.replace(removeCall, 'answer = testSiloCall(r.server, "/api/v2/requests/" + requestPath, { method: "DELETE"');
        // Every other Silo call here can be scripted too (testSiloCall falls back to silo.Call when
        // nothing is), and an issue poster's title read goes to a fake
        text = text.split('silo.Call(').join('testSiloCall(');
        const posterRead = 'item = silo.GetItem(r, id)';
        assert.ok(text.includes(posterRead), 'The issue poster read is where the tests expect it');
        text = text.replace(posterRead, 'item = testSiloGetItem(r, id)');
    }
    if (file.endsWith('SiloSubtitleSync.bs') || file.endsWith('SiloCatalog.bs') || file.endsWith('SiloActions.bs')) {
        assert.ok(text.includes('silo.Call('), `${file} calls Silo where the tests expect it`);
        text = text.replaceAll('silo.Call(', 'testSiloCall(');
    }
    source += '\n' + text;
}
source += '\n' + await readFile('test/silo.bs', 'utf8');
source += '\n' + await readFile('test/silo-watch-party.bs', 'utf8');
source += '\n' + (await readFile('source/utils/siloRoomSocket.bs', 'utf8')).replace(/^import .*$/gm, '');
source += '\n' + await readFile('test/silo-room-socket.bs', 'utf8');
source += '\n' + (await readFile('source/utils/siloPlaybackControl.bs', 'utf8')).replace(/^import .*$/gm, '');
source += '\n' + await readFile('test/silo-playback-control.bs', 'utf8');
source += '\n' + await readFile('test/silo-playback-control-api.bs', 'utf8');
source += '\n' + await readFile('test/friends-chat.bs', 'utf8');
// Keep the SDK callers themselves: only their URL-transfer boundary is a fixture.
const sdk = await readFile('source/api/sdk.bs', 'utf8');
source += '\nnamespace api\nnamespace items\n';
for (const name of ['GetByID', 'GetLocalTrailers', 'GetLatest', 'GetSpecialFeatures', 'GetImageURL']) {
    source += '\n' + sdk.match(new RegExp(`        function ${name}\\([^]*?        end function`))[0];
}
source += '\nend namespace\nend namespace\n';
const directory = await mkdtemp(path.join(tmpdir(), 'moonfin-emby-'));
const program = new bsc.Program({ rootDir: directory, sourceMap: false });
try {
    const input = path.join(directory, 'test.bs');
    const file = program.setFile({ src: input, dest: "source/test.bs" }, source);
    assert.equal(file.getDiagnostics().length, 0, 'Test source must parse');
    program.validate();
    const { code } = await program.getTranspiledFileContents(input);
    const output = path.join(directory, 'test.brs');
    await writeFile(output, code);
    let stdout = '';
    let stderr = '';
    brs.registerCallback(message => {
        if (typeof message !== 'string') return;
        const comma = message.indexOf(',');
        const [kind, text] = [message.slice(0, comma), message.slice(comma + 1)];
        if (kind === 'print') stdout += text;
        else if (kind === 'warning' || kind === 'error') stderr += text;
    });
    // Times in the tests are UTC, as on a device set to it
    const device = { ...brs.DefaultDeviceInfo, timeZone: 'UTC', timeZoneIANA: 'UTC', timeZoneAuto: false, timeZoneOffset: 0 };
    const payload = await brs.createPayloadFromFiles([path.basename(output)], device, new Map(), directory);
    const result = await brs.executeFile(payload).catch(error => { throw new Error(stderr + stdout, { cause: error }); });
    assert.equal(result.exitReason, brs.AppExitReason.UserNav, stderr + stdout);
    assert.equal(stderr, '', stderr);
    assert.doesNotMatch(stdout, /FAIL:/, stdout);
    assert.match(stdout, /PASS: server compatibility/, stdout);
    process.stdout.write(stdout);
} finally {
    program.dispose();
    await rm(directory, { recursive: true, force: true });
}

// The server list opens Add Server, which offers an address or Emby Connect and shows the server it
// found before anyone signs in
assert.match(await readFile('components/config/SetServerScreen.xml', 'utf8'), /<AddServerDialog id="addServerDialog"/, 'Add Server opens over the server list');
assert.match(await readFile('components/config/SetServerScreen.bs', 'utf8'), /const SERVER_HOLD_SECONDS = 0\.5/, 'Holding OK on a saved server offers to remove it');
const addServerDialog = await readFile('components/login/AddServerDialog.bs', 'utf8');
assert.match(addServerDialog, /m\.top\.embyConnectChosen = true/, 'Add Server offers Emby Connect');
assert.match(addServerDialog, /sub onFoundServerChanged\(\)[^]*?showStep\("found"\)/, 'and shows the server it found');
const serverFlow = await readFile('source/ShowScenes.bs', 'utf8');
assert.match(serverFlow, /else if request\.fromDialog = true[^]*?screen\.foundServer = \{/, 'which the sign in flow answers before opening the server');
assert.match(serverFlow, /if CreateEmbyConnectGroup\(\)/);
assert.match(serverFlow, /if shownUsers > 0\s+goto user_select/, 'Back from sign in returns to the accounts Who\'s watching listed');
assert.match(await readFile('components/embyConnect/EmbyConnectScene.xml', 'utf8'), /extends="SigninScene"/);
process.stdout.write('PASS: sign-in entry wiring (8 checks)\n');

for (const detailStyle of ['components/details/SpotlightItemDetails.bs', 'components/details/MinimalistItemDetails.bs']) {
    const detailSource = await readFile(detailStyle, 'utf8');
    assert.match(detailSource, /sub init\(\)[^]*?m\.trackData = \{\}/, `${detailStyle} initializes shared track state`);
}
const miscSource = await readFile('source/utils/misc.bs', 'utf8');
const probe = miscSource.match(/function probeServerCandidates\([^]*?end function/)[0];
assert.match(probe, /if req\.AsyncGetToString\(\)/, 'Discovery only counts transfers that started');
assert.match(probe, /TotalSeconds\(\) < 45/, 'Discovery keeps a finite late-response window');
assert.match(probe, /wait\(250, port\)/, 'Discovery polls until the bounded deadline');
assert.doesNotMatch(probe, /wait\(0, port\)/, 'Discovery must not wait forever');
assert.match(probe, /GetResponseCode\(\) > 0 then probeState\.answered = true/, 'Discovery notes when the host answered at all');
const infer = miscSource.match(/function inferServerUrl\([^]*?end function/)[0];
assert.match(infer, /if not probeState\.answered then return ""[^]*?urlCandidates\(url, true\)/, 'The /emby pass only runs when the host answered the plain pass');
for (const detailStyle of ['components/details/ItemDetails.bs', 'components/details/ModernItemDetails.bs', 'components/details/NouveauItemDetails.bs', 'components/details/SpotlightItemDetails.bs', 'components/details/MinimalistItemDetails.bs']) {
    const detailSource = await readFile(detailStyle, 'utf8');
    assert.match(detailSource, /trailerAvailable = detailHasTrailer\(itemData\)/, `${detailStyle} counts local trailers as numbers`);
}
const extrasButtonHost = await readFile('components/details/detailButtonHost.bs', 'utf8');
assert.match(extrasButtonHost, /sub onDetailExtrasChanged\(\)[^]*?detailExtrasSignature\(\) = m\.builtExtrasSignature then return/, 'An unchanged trailer and parts answer doesn\'t rebuild the button row');
for (const dataNode of ['components/data/TVEpisodeData.bs', 'components/data/RecordingData.bs']) {
    const dataSource = await readFile(dataNode, 'utf8');
    assert.match(dataSource, /if m\.top\.posterURL = "" then setPoster\(\)/, `${dataNode} keeps the caller's thumbnail`);
}

const eventHandlers = await readFile('source/MainEventHandlers.bs', 'utf8');
const refreshDetails = eventHandlers.match(/sub onRefreshMovieDetailsDataEvent\(\)[^]*?end sub/)[0];
assert.match(refreshDetails, /selectedPartId[^]*?selectedPartId = currentItemID/, 'Only the selected multipart item preserves old extras');
assert.match(refreshDetails, /additionalParts = \{\}[^]*?trailerAvailable = false/, 'Normal item changes clear stale async extras');
assert.match(refreshDetails, /startDetailExtras\(currentScene, itemData\.json, serverData, true\)/, 'Normal item changes restart optional extras');

const screenHost = await readFile('components/details/detailScreenHost.bs', 'utf8');
assert.match(screenHost, /selectedPartId = chainLookupReturn\(m\.top, "selectedPart\.id", ""\)[^]*?if not isValidAndNotEmpty\(selectedPartId\) then return/, 'Clearing multipart selection is safe');
assert.match(await readFile('components/details/ItemDetails.bs', 'utf8'), /yPos = placePoster\(yPos\) \+ 23\s+buttonRowContainer = /, 'Classic\'s buttons start under the poster as well as the text');
assert.match(await readFile('components/extras/ExtrasRowList.bs', 'utf8'), /addRowSize\(\[400, 280 \+ 32 \* describeLines\]\)/, 'The ring around a Classic episode takes in its description');
const showScenes = await readFile('source/ShowScenes.bs', 'utf8');
assert.match(showScenes, /if not group\.hasField\("detailExtrasTask"\) then group\.addField/, 'Detail extras task can be restarted on one screen');
assert.match(showScenes.match(/sub fillDetailsPage\([^]*?end sub/)[0], /if load\.task\.blocked\s+ShowBlockedTitle\(\)\s+if isValid\(group\) then m\.global\.sceneManager\.callFunc\("removeScene", group\)/, 'A title that turns out blocked takes its page and the card\'s backdrop down behind the lock');
assert.match(showScenes.match(/sub fillDetailsPage\([^]*?end sub/)[0], /parentalControls\.WithoutBlockedItems\(load\.task\.seasons, chainLookupReturn\(metaData\.json, "OfficialRating", ""\)\)/, 'A series page drops blocked seasons, judging unrated ones by the series');
assert.match(showScenes.match(/function CreateSeriesDetailsGroupInternal\([^]*?end function/)[0], /openDetailsPage\(card, seriesID, seriesServerData, "series", true\)/, 'A series page goes up from its card and reads the show and its seasons in a task');
assert.match(showScenes.match(/function CreateSeasonDetailsGroupByID\([^]*?end function/)[0], /openDetailsPage\(card, seasonID, serverData, "season", true, seriesID\)/, 'A season page goes up from its card and reads the season and its episodes in a task, on the server the card came from');
assert.match(showScenes.match(/function CreatePersonView\([^]*?end function/)[0], /openDetailsPage\(personData, personData\.id, getServerInfoFromItem\(personData\), "person", true\)/, 'and so does a person page');
for (const [view, kind] of [['CreateArtistView', 'musicartist'], ['CreateAlbumView', 'musicalbum'], ['CreatePlaylistView', 'playlist']]) {
    assert.match(showScenes.match(new RegExp(`(?:function|sub) ${view}\\([^]*?end (?:function|sub)`))[0], new RegExp(`openDetailsPage\\(\\w+, \\w+\\.id, invalid, "${kind}", true\\)`), `${view} reads the item and its list in a task`);
}
assert.doesNotMatch(showScenes, /\b(?:ItemMetaData|ItemMetaDataForServer|TVEpisodes|MusicAlbumList|AppearsOnList|GetSongsByArtist|MusicSongList|PlaylistItemList)\(/, 'No details page reads its item or its lists on the main thread');
assert.match(showScenes.match(/sub fillDetailsPage\([^]*?end sub/)[0], /if load\.task\.blocked[^]*?if load\.ownPage\s+fillOwnPage\(load, metaData\)/, 'A season, person or music page that turns out blocked goes behind the lock like a title');
const ownPageFill = showScenes.match(/sub fillOwnPage\([^]*?end sub/)[0];
assert.match(ownPageFill, /group\.seasonEpisodesData = lists\.episodes[^]*?group\.resumeSeriesId = load\.task\.seriesId/, 'A season page gets its episodes and asks for the show\'s Resume');
assert.match(ownPageFill, /if lists\.DoesExist\("songsOnly"\)\s+[^]*?popScene"\)\s+message_dialog\(tr\("Unable to find any albums or songs belonging to this artist"\)\)[^]*?newOwnScreen\("musicalbum", "AlbumDetails"\)/, 'An artist with only songs opens on the album screen, and one with none says so');
const detailItemTask = await readFile('components/details/DetailItemTask/DetailItemTask.bs', 'utf8');
assert.match(detailItemTask, /m\.top\.blocked = blockedContent\.IsBlocked\(found\.json\)\s+if not m\.top\.blocked then m\.top\.lists = readLists\(pageKind\)/, 'A blocked item\'s episodes and tracks aren\'t read');
assert.match(detailItemTask, /ItemMetaData\(m\.top\.itemId, pageKind = ""\)/, 'Only a title asks Silo for its stored subtitles');
assert.match(detailItemTask.match(/function readLists\([^]*?end function/)[0], /TVEpisodes\(m\.top\.seriesId, id\)[^]*?GetSongsByArtist\(id\)\s+if not isValid\(songs\) then songs = MusicSongList\(id\)/, 'The task reads a season\'s episodes and a songs-only artist\'s songs');
assert.match(screenHost.match(/sub itemContentChanged\(\)[^]*?end sub/)[0], /^\s+if isValid\(m\.cardHeld\) then m\.cardHeld\.opacity = 1/m, 'A page held for its item shows once the item lands');
assert.match(await readFile('source/Main.bs', 'utf8'), /isNodeEvent\(msg, "detailItemRead"\)\s+onDetailItemRead\(msg\)/, 'The main loop fills in a details page when its item lands');

const buttonHost = await readFile('components/details/detailButtonHost.bs', 'utf8');
assert.match(buttonHost.match(/sub onDetailExtrasChanged\(\)[^]*?end sub/)[0], /rebuildButtonRow\(\)/, 'A late extras answer rebuilds the button row');
const toggleWatched = buttonHost.match(/sub toggleWatched\(\)[^]*?end sub/)[0];
assert.match(toggleWatched, /itemData\.UserData\.PlaybackPositionTicks = 0[^]*?if hadProgress then rebuildButtonRow\(\)/, 'Marking watched or unwatched drops the Resume button');
const rebuildRow = buttonHost.match(/sub rebuildButtonRow\(\)[^]*?end sub/)[0];
assert.match(rebuildRow, /selectedId = m\.buttonGroups\[previousIndex\]\.id/, 'Async button rebuild remembers logical selection');
assert.match(rebuildRow, /m\.currentButtonIndex = i[^]*?if focusedId <> "" then focusButton\(i\)/, 'Async button rebuild restores index without stealing focus');
assert.match(buttonHost.match(/sub addButtons\([^]*?end sub/)[0], /if kind = "series" or kind = "season"\s+addSeriesButtons\(kind\)/, 'A season gets the series row');
assert.match(buttonHost, /buttonAction = "seasonPlay"\s+m\.top\.shufflePlay = false\s+m\.top\.playSeasonFromStart/, 'Play after Shuffle plays the season in order');
assert.match(buttonHost, /buttonAction = "seriesShuffle"[^]*?if not isValid\(m\.getShuffleEpisodesTask\) then m\.getShuffleEpisodesTask = CreateObject\("roSGNode", "GetShuffleEpisodesTask"\)/, 'Series shuffle creates the episode task when the style has none');
assert.match(screenHost, /sub onShuffleEpisodeDataLoaded\(\)\s+m\.getShuffleEpisodesTask\.unobserveField\("data"\)\s+' A failed or empty read queues nothing\s+data = m\.getShuffleEpisodesTask\.data\s+if not isValid\(data\) or not isValidAndNotEmpty\(data\.items\) then return\s+m\.global\.queueManager\.callFunc\("set", data\.items\)/, 'A failed shuffle episode read queues nothing instead of erroring');

const remoteItems = await readFile('source/api/Items.bs', 'utf8');
const remoteMetadata = remoteItems.match(/function ItemMetaDataForServer\([^]*?end function/)[0];
assert.match(remoteMetadata, /serverItemMetadataPath\(id, serverData\.userId, isEmbyServer\(serverData\.serverUrl\)\)/, 'Remote metadata uses server-specific canonical path');
const remotePlaybackInfo = remoteItems.match(/function ItemPostPlaybackInfoForServer\([^]*?end function/)[0];
assert.match(remotePlaybackInfo, /if asksForServerStream\(options, [^\n]*\)\s+(?:'[^\n]*\s+)*params\.EnableDirectPlay = false/, 'Remote Live TV retry disables direct play to request a remux');

const favoriteWrites = await readFile('components/ItemGrid/FavoriteItemsTask.bs', 'utf8');
assert.match(favoriteWrites, /APIRequestForServer\([^]*?"UserFavoriteItems\/" \+ itemId/, 'Remote favorites use the shared request builder');
assert.doesNotMatch(favoriteWrites, /Substitute\([^\n]*favoriteitems|serverData\.serverUrl\s*\+/i, 'Remote favorites don\'t concatenate server URLs');

const playstateWrites = await readFile('components/PlaystateTask.bs', 'utf8');
assert.match(playstateWrites, /APIRequestForServer\([^]*?"UserPlayedItems\/" \+ itemId/, 'Remote playstate writes use canonical routes');
assert.doesNotMatch(playstateWrites, /normalizedUrl \+ "\/Users\//, 'Remote playstate writes do not concatenate legacy routes');
assert.match(playstateWrites, /resp\.AddHeader\("Content-Type", "application\/json"\)\s+code = requestResponse\(resp, "POST", params\)\.status\s+closeEmbyPlayback\(serverData, requestParams, code >= 200 and code < 300\)/, 'A stop the server took isnt followed by a second close of its live stream');
assert.match(await readFile('components/video/VideoPlayerView.bs', 'utf8'), /sendPlaystate\(state, params, state = "stop" and isValidAndNotEmpty\(params\.LiveStreamId\)\)/, 'A live stop goes on a task of its own');

const signOut = (await readFile('source/api/userauth.bs', 'utf8')).match(/sub SignOut\([^]*?end sub/)[0];
assert.match(signOut, /m\.global\.removeField\("collectionOwners"\)/, 'Signing out drops the collections the last account was told about');
assert.match(showScenes.match(/sub DeleteFromServerList\([^]*?end sub/)[0], /ForgetServerLogins\(urlToDelete\)[^]*?registry_delete\(serverIdentityKey\(urlToDelete\), "ServerTypes"\)/, 'Removing a server ends its logins before its type, which their sign-out headers need, is forgotten');
assert.match((await readFile('source/api/userauth.bs', 'utf8')).match(/sub DeleteUserRegistrySection\([^]*?end sub/)[0], /login = sessionLoginOf\(userId\)\s+endSiloLoginIfLast\(userId\)[^]*?m\.pendingEndLogins\.push\(login\)/, 'A Jellyfin or Emby user who signs out is signed out on the server too');
assert.match(signOut, /session\.user\.Logout\(\)[^]*?endLoginsInBackground\(m\.pendingEndLogins\)/, 'A sign out ends the login on the server once the app is through with it');
assert.match(await readFile('components/tasks/EndLoginsTask.bs', 'utf8'), /\.status <> 401 or login\.refresh = "" then return\n[^]*?\/api\/v2\/auth\/refresh/, 'A removed Silo login whose access token expired is renewed once to end it');
assert.match(showScenes.match(/sub DeleteFromServerList\([^]*?end sub/)[0], /plexMachineId = plexServers\.MachineIdAt\(urlToDelete\)\n\s+if plexMachineId <> "" then registry_delete\(plexMachineId, PLEX_SERVERS_SECTION\)/, 'A removed Plex server loses its saved addresses, so discovery offers it again');
const handlers = await readFile('source/MainEventHandlers.bs', 'utf8');
assert.equal(handlers.match(/isLiveTvChannel\((selectedItemType|node\.type)\)/g).length, 3, 'Quick play and both selection paths tune either channel type');
assert.match(await readFile('components/home/HomeRows.bs', 'utf8'), /tr\("Since you watched %1"\)\.Replace\("%1", seedName\)/, 'The Since you watched title is translated whole, so a language can put the title where it reads right');
for (const locale of ['en_US', 'ca', 'de_DE', 'fr', 'fr_CA', 'pt_BR']) {
    assert.match(await readFile(`locale/${locale}/translations.ts`, 'utf8'), /<source>Since you watched %1<\/source>[^]*?<translation>[^<]*%1[^<]*<\/translation>/, `${locale} has the Since you watched title`);
}

assert.match(await readFile('source/utils/settingsSync.bs', 'utf8'), /"kind": "pluginDynamic",\s+"type": "none",\s+"enabled": enabled,\s+"order": order,\s+"serverId": owner,\s+"pluginSource": entry\.source,\s+"pluginSection": section,\s+"pluginAdditionalData": entry\.itemId,\s+"pluginDisplayText": entry\.title\s+\}/, 'A picked row goes to the server with its keys as the other clients spell them');
assert.match(await readFile('components/settings/settings.bs', 'utf8'), /"homeSections": settingsSync\.HomeSectionsPayload\(\),\s+"homeRowOrder": settingsSync\.RowOrderPayload\(\)/, 'The home layout goes to the server under its keys as spelled, since BrightScript lowercases bare keys');
assert.match(await readFile('source/utils/settingsSync.bs', 'utf8'), /pluginKey: "hiddenDetailSectionsTv", rokuKey: "ui\.itemdetail\.hiddenSections", type: "jsonArray"/, 'The hidden detail sections travel with the other clients');
assert.match(await readFile('source/utils/settingsSync.bs', 'utf8'), /\{ pluginKey: "hideWatchedInRecentRows", rokuKey: "ui\.home\.hideWatchedInRecentRows", type: "bool" \}/, 'Hide Watched travels with the other clients');
assert.match(await readFile('source/utils/userConfigSync.bs', 'utf8'), /"ui\.home\.hideWatchedInRecentRows"\) then return "HidePlayedInLatest"/, 'Hide Watched follows the account setting the server hides played titles by');
assert.match(await readFile('source/Main.bs', 'utf8'), /not isValid\(get_user_setting\(recentRows\.HIDE_WATCHED_SETTING\)\) and toBoolean\(chainLookupReturn\(m\.global\.session, "user\.Configuration\.HidePlayedInLatest", false\)\)/, 'Someone who never set Hide Watched starts from their account');
const recentLoader = await readFile('components/home/LoadItemsTask.bs', 'utf8');
assert.match(recentLoader.match(/function loadRecentlyReleased\([^]*?end function/)[0], /if hideWatched then params\.filters = "IsUnplayed"/, 'Recently Released asks for unplayed titles while Hide Watched is on');
assert.match(recentLoader.match(/function loadLatestMedia\([^]*?end function/)[0], /params\.limit = LATEST_FULL_PAGE/, 'A Recently Added row Hide Watched left short asks once for a full page');
assert.match(await readFile('components/home/HomeRows.bs', 'utf8'), /HIDE_WATCHED_SETTING, false\) then params\.Filters = "IsUnplayed"/, 'The multi-server Recently Released row follows Hide Watched');
assert.match(await readFile('components/home/MediaBarTask.bs', 'utf8'), /if m\.top\.hideWatched then query\.filters = "IsUnplayed"/, 'The media bar Recently Released pool follows Hide Watched');
const recentOptions = await readFile('components/settings/settings.bs', 'utf8');
assert.match(recentOptions, /takeSettings\(configTree, \["ui\.home\.hideWatchedInRecentRows", /, 'Hide Watched leads the recent rows options');
assert.match(recentOptions, /settingsSection\("RECENTLY ADDED AND RELEASED"\)/, 'The recent rows options name both rows');

const multiServerUtils = await readFile('source/utils/multiserver.bs', 'utf8');
const imageBuilder = multiServerUtils.match(/function buildImageURLForServer\([^]*?end function/)[0];
assert.match(imageBuilder, /return buildURLForServer\(/, 'Remote images use the shared query-safe builder');

const homeRows = await readFile('components/home/HomeRows.bs', 'utf8');
assert.doesNotMatch(homeRows, /task\.endpoint = "\/Users\/\{userId\}\/(?:Items|Views)/, 'Home multi-server routes stay canonical');
assert.match(homeRows, /task\.endpoint = "\/UserItems\/Resume"/, 'Continue Watching uses the canonical user-items route');
assert.match(homeRows, /task\.endpoint = "\/UserViews"/, 'Library discovery uses the canonical user-views route');
assert.doesNotMatch(homeRows, /baseUrl \+ "\/Items\//, 'Remote row artwork uses the shared builder');

const legacyUserRoute = /["`]\/?Users\/(?:\{0\}|\{userId\}|\$\{[^}]+\})\/(?:Items|Views|FavoriteItems|PlayedItems)\b/i;
let scannedRoutes = 0;
for await (const file of glob('{components,source}/**/*.{bs,xml}')) {
    scannedRoutes++;
    assert.doesNotMatch(await readFile(file, 'utf8'), legacyUserRoute, `${file} uses the flat user routes`);
}
assert.ok(scannedRoutes > 100, 'The route scan found the app sources');

// The device lowercases a bare key in a literal, which the player API turns away, and brs-node doesnt.
const youtubeSource = await readFile('source/utils/youtubeTrailer.bs', 'utf8');
assert.ok(['"videoId":', '"clientName":', '"clientVersion":', '"contentCheckOk":', '"racyCheckOk":', '["visitorData"]'].every(key => youtubeSource.includes(key)), 'The YouTube request keeps its camelCase keys');
const controlFrames = await readFile('source/utils/siloPlaybackControl.bs', 'utf8');
assert.ok(['{ "type": "hello", "session_id":', '"client": { "name":', '"capabilities": { "commands":', '{ "type": "ack", "command_id":', '{ "type": "result", "command_id":'].every(key => controlFrames.includes(key)), 'Silo control frames quote their keys, since a bare key reaches Silo lowercased on the device');
assert.match(await readFile('source/api/silo/SiloPlaybackControl.bs', 'utf8'), /return \{ "installation_id": installationId \}/, 'The control ticket body quotes its key');

const seerrTask = await readFile('components/seerr/SeerrAPITask.bs', 'utf8');
assert.match(seerrTask, /url = buildServerURL\(serverUrl, targetPath, queryParams\)/, 'Plugin proxy preserves saved server query through shared compositor');

const extrasTask = await readFile('components/extras/LoadExtrasTask.bs', 'utf8');
assert.match(extrasTask, /function multiServerExtrasImageURL\([^]*?return buildURLForServer\(/, 'Remote detail extras images use the shared builder');
assert.doesNotMatch(extrasTask, /normalizedServerUrl \+ "\/Items\//, 'Remote detail extras do not concatenate server URLs');

const itemApi = await readFile('source/api/Items.bs', 'utf8');
for (const name of ['MusicAlbumList', 'AppearsOnList', 'GetSongsByArtist', 'MusicSongList', 'CreateArtistMix']) {
    const fn = itemApi.match(new RegExp(`function ${name}\\([^]*?end function`))[0];
    assert.match(fn, /APIRequest\("Items"/, `${name} uses the flat Jellyfin item route`);
    assert.doesNotMatch(fn, /Users\/\{0\}\/Items/, `${name} does not hard-code a legacy user route`);
}
assert.match(itemApi.match(/function AudioItem\([^]*?end function/)[0], /serverItemMetadataPath\(/, 'Audio metadata uses the server-aware item route');
assert.match(itemApi.match(/function GetIntroVideos\([^]*?end function/)[0], /serverItemMetadataPath\([^]*?\) \+ "\/Intros"/, 'Cinema intros use the server-aware item route');

const sdkSource = await readFile('source/api/sdk.bs', 'utf8');
const localTrailers = sdkSource.match(/function GetLocalTrailers\([^]*?end function/)[0];
assert.match(localTrailers, /APIRequestForServer\(serverData\.serverUrl, userId, serverData\.authToken/, 'Remote local trailers use the item server request');

const mainActions = await readFile('source/MainActions.bs', 'utf8');
const trailerAction = mainActions.match(/sub onTrailerButtonClicked\([^]*?end sub/)[0];
assert.match(trailerAction, /trailerItemId = chainLookupReturn\(itemContent, "id", ""\)/, 'Trailer lookup uses the detail item id');
assert.match(trailerAction, /getServerInfoFromItem\(itemContent\)/, 'Trailer lookup reads the detail item server');
assert.match(trailerAction, /GetLocalTrailers\(trailerItemId, trailerParams, trailerServerData\)/, 'Trailer lookup passes destination server context');
assert.match(trailerAction, /trailer\["_serverUrl"\] = trailerServerData\.serverUrl/, 'Remote trailers keep destination metadata for playback');

const quickplaySource = await readFile('source/utils/quickplay.bs', 'utf8');
const resumeHelper = quickplaySource.match(/sub applyResumeStartingPoint\([^]*?end sub/)[0];
assert.match(resumeHelper, /positionTicks <= 0 then return[^]*?item\.startingPoint = positionTicks/, 'Resume helper only copies positive playback positions');

const seriesLocal = quickplaySource.match(/sub seriesLocal\([^]*?end sub/)[0];
assert.match(seriesLocal, /if quickplayFromResume[^]*?GetResumeItems\([^]*?applyResumeStartingPoint\(data\.Items\[0\]\)/, 'Local series Resume prefers a resumable episode and copies its position');
assert.match(seriesLocal, /GetNextUp\([^]*?if quickplayFromResume then quickplay\.applyResumeStartingPoint\(data\.Items\[0\]\)/, 'Local Next Up fallback preserves a resume position when present');

const seriesRemoteStart = quickplaySource.indexOf('    sub seriesForServer(');
const seriesRemoteEnd = quickplaySource.indexOf("    ' More than one TV Show Series.", seriesRemoteStart);
assert.ok(seriesRemoteStart >= 0 && seriesRemoteEnd > seriesRemoteStart, 'Remote series quick-play block is present');
const seriesRemote = quickplaySource.slice(seriesRemoteStart, seriesRemoteEnd);
assert.match(seriesRemote, /quickplayFromResume[^]*?resumeUrl = "UserItems\/Resume"[^]*?if quickplayFromResume[^]*?APIRequestForServer\([^]*?resumeUrl/, 'Remote series Resume queries the resumable endpoint first');
assert.match(seriesRemote, /applyResumeStartingPoint\(data\.Items\[0\]\)/, 'Remote series Resume copies the saved playback position');

const seasonQuickplay = quickplaySource.match(/sub season\(itemNode as object\)[^]*?end sub/)[0];
assert.match(seasonQuickplay, /for i = 0 to unwatchedData\.Items\.count\(\) - 1[^]*?firstUnwatchedEpisodeIndex = i\b/, 'Season Play starts from the first unwatched episode\'s place in the list, not its episode number');

const videoLoader = await readFile('components/ItemGrid/LoadVideoContentTask.bs', 'utf8');
const episodeWindow = videoLoader.match(/sub addNextEpisodesToQueue\([^]*?end sub/)[0];
assert.match(episodeWindow, /if i = targetIndex and isValid\(playingItem\)\s+windowQueue\.push\(playingItem\)/, 'The rebuilt episode queue keeps the playing item and its start position');

const introPlayback = videoLoader.match(/function getIntroVideosForPlayback\([^]*?end function/)[0];
assert.match(introPlayback, /serverItemMetadataPath\([^]*?APIRequestForServer\(/, 'Remote prerolls are requested from the item server');

const additionalPartsPlayback = videoLoader.match(/function getAdditionalPartsForPlayback\([^]*?end function/)[0];
assert.match(additionalPartsPlayback, /APIRequestForServer\([^]*?AdditionalParts[^]*?tagPlaybackServerItems/, 'Remote multipart videos stay on the item server');

const segmentPlayback = videoLoader.match(/function getMediaSegmentsForPlayback\([^]*?end function/)[0];
assert.match(segmentPlayback, /isEmbyServer\(serverData\.serverUrl\) then return invalid[^]*?APIRequestForServer/, 'Remote segment lookup skips Emby and uses the target Jellyfin server');

const episodePlayback = videoLoader.match(/function getShowEpisodesForPlayback\([^]*?end function/)[0];
assert.match(episodePlayback, /targetParams\.UserId = serverData\.userId[^]*?APIRequestForServer[^]*?tagPlaybackServerItems/, 'Remote autoplay episodes keep server metadata');

const nextEpisodeQueue = videoLoader.match(/sub addNextEpisodesToQueue\([^]*?end sub/)[0];
assert.match(nextEpisodeQueue, /ItemMetaDataForServer\(serverData, videoID\)[^]*?getShowEpisodesForPlayback\(showID, urlParams, serverData\)/, 'Remote next-episode queue resolves on the item server');

const finishEpisode = videoLoader.match(/sub addEpisodeToShowAtFinish\([^]*?end sub/)[0];
assert.match(finishEpisode, /ItemMetaDataForServer\(serverData, videoID\)[^]*?getShowEpisodesForPlayback\(showID, urlParams, serverData\)/, 'Remote finish autoplay resolves on the item server');

const preferredAudio = videoLoader.match(/function FindPreferredAudioStream\([^]*?end function/)[0];
assert.match(preferredAudio, /getPlaybackItem\(m\.top\.itemId, playbackServerData\(\)\)/, 'Remote preferred-audio fallback reads metadata from the item server');

const playbackInfoTask = await readFile('components/GetPlaybackInfoTask.bs', 'utf8');
const playbackSessionLookup = playbackInfoTask.match(/function findPlaybackSession\([^]*?end function/)[0];
assert.match(playbackSessionLookup, /APIRequestForServer\(serverUrl, serverUserId, serverAuthToken, "Sessions", \{\}\)[^]*?api\.sessions\.Get\(\{\}\)/, 'Remote playback stats query the item server while local stats keep the active session path');

assert.match(remoteMetadata, /data\.type = "Audio" or data\.type = "AudioBook"[^]*?MusicSongData[^]*?PosterImageForServer/, 'Remote audio metadata uses the same song node path as local playback');

const loadItemsTask = await readFile('components/home/LoadItemsTask.bs', 'utf8');
const remoteAudioStream = loadItemsTask.match(/function loadAudioStreamForServer\([^]*?end function/)[0];
assert.match(remoteAudioStream, /ItemMetaDataForServer\([^]*?ItemPostPlaybackInfoForServer\(/, 'Remote audio stream negotiates playback on the item server');
assert.match(remoteAudioStream, /APIRequestForServer\([^]*?Audio\/[^]*?Lyrics/, 'Remote Jellyfin lyrics use the item server');
assert.match(remoteAudioStream, /authenticatedResourceURL\([^]*?authRequestForServer\(/, 'Remote audio resources carry the owning server authentication');
assert.match(loadItemsTask, /itemsToLoad, "audioStream"[^]*?loadItemsTaskServerData\(\)[^]*?loadAudioStreamForServer/, 'Audio stream task selects the owning server');
assert.match(loadItemsTask, /itemsToLoad, "backdropImage"[^]*?backdropImageForServer/, 'Audio backdrop task selects the owning server');

const audioPlayer = await readFile('components/mediaPlayers/AudioPlayer.bs', 'utf8');
assert.match(audioPlayer, /setTaskServerFromItem\(m\.LoadAudioStreamTask, currentItem\)/, 'Audio player passes queue-item server data to the stream task');
assert.match(audioPlayer, /getServerInfoFromItem\(currentItem\)[^]*?params\.serverData = serverData[^]*?params\.UserId = serverData\.userId/, 'Audio playstate is reported to the owning server');

const audioPlayerView = await readFile('components/music/AudioPlayerView.bs', 'utf8');
assert.match(audioPlayerView, /setTaskServerFromItem\(m\.LoadMetaDataTask, currentItem\)/, 'Audio metadata task follows the queue-item server');
assert.match(audioPlayerView, /setArtwork\(currentItem, itemJson\)[^]*?sub setArtwork\(item as object[^]*?audioArtworkURL\(item, artId, ImageType\.PRIMARY/, 'Audio artwork uses the queue-item server');
assert.match(audioPlayerView, /audioArtworkURL\(queueItem, audioArtId\(itemJson\)/, 'Up Next thumbnails use each queue item server');

const detailApiTask = await readFile('components/JellyfinAPITask.bs', 'utf8');
assert.match(detailApiTask, /request\.serverData[^]*?APIRequestForServer\(serverData\.serverUrl, serverData\.userId, serverData\.authToken/, 'Detail API task can target the item server');
assert.match(detailApiTask, /LookupCI\("UserId"\)[^]*?targetParams\.UserId = serverData\.userId/, 'Remote detail requests replace active-session user ids');

const detailActions = await readFile('source/utils/detailActions.bs', 'utf8');
assert.match(detailActions, /function withDetailActionServer\([^]*?getServerInfoFromItem\(m\.top\.itemContent\)[^]*?serverIdentityKey\([^]*?request\.serverData = serverData/, 'Detail rating and delete actions carry the item server context, but not for the signed-in server');
assert.match(detailActions, /task\.request = withDetailActionServer\(request\)/, 'Detail action tasks use the item server wrapper');
assert.match(detailActions, /if not personPage and not isSiloServer\(serverUrl\)/, 'A Silo title offers no Add to Playlist');
assert.match(detailActions, /if isTitle and serverKeepsRating\(itemType, serverUrl\)/, 'The Rate button goes by what the item server rates');
assert.match(detailActions, /function offersFavorite\([^]*?return serverKeepsFavorite\(/, 'The Favorite button goes by what the item server keeps favorites on');
assert.match(await readFile('components/tvshows/SeasonDetails.bs', 'utf8'), /if offersFavorite\(json\)\n\s+candidates\.push\(\{ id: "favorite"/, 'The season page follows the same favorite rule');
assert.match(await readFile('components/itemMenu/itemMenuHost.bs', 'utf8'), /noFavorite: not serverKeepsFavorite\(/, 'and so does a card menu');
assert.match(await readFile('components/settings/settings.bs', 'utf8'), /if requirement = "syncPlay" then return not isEmbyServer\(\) and not isPlexServer\(\) and not isSiloServer\(\)/, 'The SyncPlay settings show on Jellyfin only');
assert.match(detailActions, /if isTitle and mayManageCollections\(foreign, signedIn\)/, 'Add to Collection on a details page follows the collection permission');

const itemMenuHost = await readFile('components/itemMenu/itemMenuHost.bs', 'utf8');
assert.match(itemMenuHost, /itemMenuShowIdentify\([^]*?itemMenuServer\(subject\.json\)[^]*?itemMenuDialog\.serverData = serverData[^]*?itemMenuShowArtwork\([^]*?itemMenuServer\(subject\.json\)[^]*?itemMenuDialog\.serverData = serverData/, 'Artwork and identify dialogs inherit the remote item server');

const artworkDialog = await readFile('components/ArtworkPickerDialog.bs', 'utf8');
assert.match(artworkDialog, /serverData: m\.top\.serverData[^]*?RemoteImages[^]*?serverData: m\.top\.serverData[^]*?RemoteImages\/Download/, 'Artwork requests stay on the item server');

const identifyDialog = await readFile('components/IdentifyDialog.bs', 'utf8');
assert.match(identifyDialog, /serverData: m\.top\.serverData[^]*?Items\/RemoteSearch[^]*?serverData: m\.top\.serverData[^]*?Items\/RemoteSearch\/Apply/, 'Identify requests stay on the item server');

process.stdout.write('PASS: Jellyfin review regressions (65 checks)\n');

// Shared Roku settings labels should describe the connected server, not Jellyfin only.
const settingsConfig = await readFile('settings/settings.json', 'utf8');
assert.match(settingsConfig, /"title": "Server Recommends"/, 'Recommendation source label is server-neutral');
const jellyfinOnlyWording = /Jellyfin Recommends|Jellyfin takes the picks|how Jellyfin should handle|What action should Jellyfin take|when Jellyfin is updated|installed on your Jellyfin server/;
assert.doesNotMatch(settingsConfig, jellyfinOnlyWording, 'Settings avoid Jellyfin-only wording for shared features');
assert.doesNotMatch(await readFile('components/settings/settings.bs', 'utf8'), /installed on your Jellyfin server/, 'Plugin connection error is server-neutral');
// Translations are keyed by the English text, so the template has to follow settings.json.
const enTemplate = await readFile('locale/en_US/translations.ts', 'utf8');
assert.match(enTemplate, /<source>Server Recommends<\/source>/, 'Translation template has the Server Recommends label');
assert.doesNotMatch(enTemplate, jellyfinOnlyWording, 'Translation template has no stale Jellyfin-only settings wording');
process.stdout.write('PASS: server-neutral settings labels (5 checks)\n');
// Every word the nav styles pass to tr() needs an English entry so it can be translated
const navStyleDir = 'components/navStyles';
const navStyleWords = new Set();
for (const name of await readdir(navStyleDir)) {
    const code = await readFile(`${navStyleDir}/${name}`, 'utf8');
    for (const match of code.matchAll(/\btr\("([^"]+)"\)/g)) navStyleWords.add(match[1]);
}
assert.ok(navStyleWords.size > 0, 'The nav styles name their words');
for (const word of navStyleWords) assert.ok(enTemplate.includes(`<source>${word}</source>`), `${word} has an English entry`);
process.stdout.write(`PASS: nav style words (${navStyleWords.size} checks)\n`);

// Names that share a glyph share one file, so every alias needs its target and no file of its own.
const achievementIcons = await readFile('source/utils/achievementsIcons.bs', 'utf8');
const iconAliases = [...achievementIcons.matchAll(/"([a-z0-9_]+)": "([a-z0-9_]+)"/g)];
assert.ok(iconAliases.length > 0, 'Achievement icon aliases are listed');
for (const [, alias, target] of iconAliases) {
    await access(`images/achievements/${target}.webp`);
    await assert.rejects(access(`images/achievements/${alias}.webp`), undefined, `${alias} shares ${target}.webp rather than keeping a copy`);
}
process.stdout.write(`PASS: achievement icon aliases (${iconAliases.length} checks)\n`);

// MaskGroup ignores the tRNS transparency of a grayscale PNG and draws the whole child, so a mask
// needs an alpha channel or a palette. A WebP mask carries its alpha flag in the header, the
// extended format in its flags byte and the lossless one next to its size.
const hasAlpha = (data, image) => {
    if (!image.endsWith('.webp')) return [3, 4, 6].includes(data[25]);
    const chunk = data.toString('ascii', 12, 16);
    if (chunk === 'VP8X') return (data[20] & 0x10) !== 0;
    if (chunk === 'VP8L') return ((data.readUInt32LE(21) >>> 28) & 1) === 1;
    return false;
};
const maskImages = new Set();
for await (const file of glob('{components,source}/**/*.{bs,xml}')) {
    const code = await readFile(file, 'utf8');
    for (const [, image] of code.matchAll(/maskUri\s*=\s*"pkg:\/(images\/[^"]+\.(?:png|webp))"/g)) maskImages.add(image);
    for (const [, image] of code.matchAll(/"pkg:\/(images\/[^"]*mask[^"]*\.(?:png|webp))"/gi)) maskImages.add(image);
}
assert.ok(maskImages.size > 10, 'The mask scan found the masks');
for (const image of maskImages) {
    assert.ok(hasAlpha(await readFile(image), image), `${image} keeps its transparency where MaskGroup reads it`);
}
process.stdout.write(`PASS: mask image formats (${maskImages.size} checks)\n`);

// A MaskGroup's size is in screen pixels, which a 720p Roku doesn't scale with the layout, so every
// mask is a ScreenMask, sized in layout pixels. One left without a size draws its bitmap unscaled.
let screenMaskChecks = 0;
for await (const file of glob('{components,source}/**/*.{bs,xml}')) {
    if (/components\/ScreenMask\.(bs|xml)$/.test(file)) continue;
    const code = await readFile(file, 'utf8');
    assert.doesNotMatch(code, /<MaskGroup\b|"MaskGroup"/, `${file} uses ScreenMask rather than MaskGroup`);
    assert.doesNotMatch(code, /mask(Size|Offset)/, `${file} sets a ScreenMask's size and offset rather than maskSize and maskOffset`);
    if (!file.endsWith('.xml')) continue;
    for (const [tag] of code.matchAll(/<ScreenMask\b[^>]*>/g)) {
        screenMaskChecks++;
        if (/\bsize=/.test(tag)) continue;
        const id = tag.match(/\bid="([^"]+)"/)?.[1];
        assert.ok(id, `${file}: a ScreenMask with no size has an id, so its code can size it`);
        // HomeBackdrop has no script, its hosts size it through homeRowStack.bs
        const script = await readFile(file.endsWith('HomeBackdrop.xml') ? 'components/home/homeRowStack.bs' : file.replace(/\.xml$/, '.bs'), 'utf8');
        const lookup = `m.top.findNode("${id}")`;
        const names = [lookup, ...[...script.matchAll(/([\w.]+) = m\.top\.findNode\("([^"]+)"\)/g)].filter((match) => match[2] === id).map((match) => match[1])];
        assert.ok(names.some((name) => script.includes(`${name}.size =`)), `${file}: ${id} is given a size`);
    }
}
assert.ok(screenMaskChecks > 30, 'The ScreenMask scan found the masks');
process.stdout.write(`PASS: masks sized for the screen (${screenMaskChecks} checks)\n`);

// Every details style fills its pickers before a reload returns early, so the lists are there on a
// first visit, and each style takes in a subtitle downloaded from it.
const detailStyles = ['ItemDetails', 'ModernItemDetails', 'MinimalistItemDetails', 'NouveauItemDetails', 'SpotlightItemDetails'];
for (const detailStyle of detailStyles) {
    const detailSource = await readFile(`components/details/${detailStyle}.bs`, 'utf8');
    assert.match(detailSource, /then SetUpTrackOptions\(itemData\)\s+if m\.loadStatus = ViewLoadStatus\.RELOAD/, `${detailStyle} fills the track pickers before a reload returns`);
    assert.match(detailSource, /subtitleDownloadDialog\.observeField\("downloadedIndex", "onSubtitleDownloaded"\)/, `${detailStyle} picks up a downloaded subtitle`);
}
process.stdout.write(`PASS: detail track pickers (${detailStyles.length * 2} checks)\n`);

// A subtitle pick lasts as long as the audio pick, and a chapter played from details keeps it.
const queueClear = (await readFile('components/manager/QueueManager.bs', 'utf8')).match(/^sub clear\(\)[^]*?^end sub/m)[0];
assert.match(queueClear, /if not m\.bypassNextPreferredAudioTrackIndexReset and not m\.bypassNextPreferredSubtitleTrackReset\s+m\.preferredSubtitleTrack = \{\}/, 'Clearing the queue keeps the subtitle pick wherever it keeps the audio pick');
const sceneManagerSource = await readFile('components/data/SceneManager.bs', 'utf8');
const pickResets = sceneManagerSource.match(/callFunc\("setPreferredAudioTrackIndex", -1\)\s+m\.global\.queueManager\.callFunc\("setPreferredAudioTrackName", string\.EMPTY\)\s+m\.global\.queueManager\.callFunc\("setPreferredSubtitleTrack", \{\}\)/g) ?? [];
assert.equal(pickResets.length, 2, 'Entering a details screen or leaving to anything else resets the subtitle pick with the audio pick');
const chapterPlays = { ModernItemDetails: 'onChapterSelected', detailTrackHost: 'playFromPosition', SpotlightItemDetails: 'onModalChapterChosen' };
for (const [detailStyle, handler] of Object.entries(chapterPlays)) {
    const body = (await readFile(`components/details/${detailStyle}.bs`, 'utf8')).match(new RegExp(`^sub ${handler}\\([^]*?^end sub`, 'm'))[0];
    assert.match(body, /callFunc\("bypassNextPreferredSubtitleTrackReset"\)\s+m\.global\.queueManager\.callFunc\("clear"\)/, `${detailStyle} keeps the subtitle pick when a chapter plays`);
}
const loadVideoSource = await readFile('components/ItemGrid/LoadVideoContentTask.bs', 'utf8');
assert.match(loadVideoSource, /shouldBurnInSubtitle\(video\.SelectedSubtitle\)\s+m\.playbackInfo = getPlaybackInfo\(video\.id, mediaSourceId, audio_stream_idx, requestedSubtitleIndex,/, 'A burn in asks the server for the track that will play');
process.stdout.write(`PASS: subtitle pick lifetime (${Object.keys(chapterPlays).length + 3} checks)\n`);

// The Spotlight File Details card, Playlist Order card and version badge follow the synced section switches.
const spotlightCards = await readFile('components/details/SpotlightCards.bs', 'utf8');
assert.match(spotlightCards.match(/^function spotlightBuilderFileDetailsCard\(\)[^]*?^end function/m)[0], /if not detailSectionLayout\.Shows\("mediaInfo"\) then return invalid/, 'Hiding Media info hides the File Details card');
assert.match(spotlightCards.match(/^function spotlightBuilderPlaylistOrderCard\(\)[^]*?^end function/m)[0], /if not detailSectionLayout\.Shows\("playlistOrder"\) then return invalid/, 'Hiding Playlist Order hides the Playlist Order card');
assert.match((await readFile('components/details/detailVersionBadgeHost.bs', 'utf8')).match(/^function versionBadgeLabel\(\)[^]*?^end function/m)[0], /detailSectionLayout\.Shows\("versionBadge"\)/, 'Hiding the version badge hides it');
assert.match((await readFile('components/details/ModernItemDetails.bs', 'utf8')).match(/^sub layoutContainer\(\)[^]*?^end sub/m)[0], /updateVersionBadge\(\)[^]*?placeVersionBadge\(logoRightEdge\(\)[^]*?placeVersionBadge\(textLineEnd\(m\.titleNode\)/, 'Modern stands the badge beside the logo, or the title without one');
process.stdout.write('PASS: version badge and spotlight sections (4 checks)\n');

// A card left in a selection field opens again when a favorite or watched change rewrites it, and
// that rewrite has to leave the card's type alone.
const extrasSelections = [
    ['ModernItemDetails', /sub openSelectedItem\(item as object\)[^]*?end if\s+m\.extrasGrid\.selectedItem = item\s+m\.extrasGrid\.selectedItem = invalid/],
    ['SpotlightItemDetails', /m\.extrasGrid\.selectedItem = item\s+m\.extrasGrid\.selectedItem = invalid/],
];
for (const [detailStyle, clearsSelection] of extrasSelections) {
    const detailSource = await readFile(`components/details/${detailStyle}.bs`, 'utf8');
    assert.match(detailSource, clearsSelection, `${detailStyle} clears the extras grid selection after handing it over`);
    assert.doesNotMatch(detailSource.replace(clearsSelection, ''), /m\.extrasGrid\.selectedItem = (?!invalid)/, `${detailStyle} has no other extras grid selection left set`);
}
const sectionModal = await readFile('components/details/SpotlightSectionModal.bs', 'utf8');
const modalHandOvers = [...sectionModal.matchAll(/m\.top\.(sectionItemSelected|studioChosen|extraChosen|menuRequested) = item\s+m\.top\.(\w+) = invalid/g)];
assert.equal(modalHandOvers.length, 5, 'The Spotlight section popup clears every card it hands to the page');
for (const [, field, cleared] of modalHandOvers) assert.equal(cleared, field, `The Spotlight section popup clears ${field} itself`);
const applyToNode = (await readFile('source/utils/userDataSync.bs', 'utf8')).match(/function ApplyToNode\([^]*?end function/)[0];
assert.match(applyToNode, /for each field in \["type", "posterURL", "thumbnailURL", "widePosterURL"\][^]*?node\.json = updated\s+node\.setFields\(kept\)/, 'A user data change keeps the type and art a card was built with');
process.stdout.write(`PASS: card selections (${extrasSelections.length * 2 + modalHandOvers.length + 2} checks)\n`);

// Only a transcode the task asked to burn in drops the player's own subtitle tracks
assert.match(videoLoader, /and shouldBurnInSubtitle\(video\.SelectedSubtitle\)[^]*?emptySubtitleProfiles: true[^]*?video\.subtitlesBurnedIn = true/, 'The task only marks a transcode burned in when it asked for that');
assert.doesNotMatch(await readFile('components/video/VideoPlayerView.bs', 'utf8'), /playback\.subs\.burnin/, 'The player goes by what the task burned in, not the setting');
process.stdout.write('PASS: subtitle burn-in wiring (2 checks)\n');

// Every load goes through one place, so a load still out is set aside rather than ignoring the RUN
const playerView = await readFile('components/video/VideoPlayerView.bs', 'utf8');
assert.equal(playerView.match(/m\.LoadMetaDataTask\.control = TaskControl\.RUN/g).length, 1, 'Only runLoad starts the load task');
assert.match(playerView, /isValid\(m\.liveChannel\) and isStringEqual\(m\.liveChannel\.id, m\.channelSwitch\.target\.Id\)/, 'A channel switch succeeds on the channel that came back');
assert.match(videoLoader, /if m\.top\.abandoned\s+releaseAbandonedLiveStream\(loaded\)[^]*?if m\.top\.releaseSession then releaseAbandonedSiloSession\(loaded\)[^]*?holder\.removeChild\(m\.top\)\s+end if/, 'A load the player set aside closes its stream instead of handing it over');
process.stdout.write('PASS: live load wiring (3 checks)\n');

// A title that runs out early ends like any other, and one being retried keeps its place in the queue
const viewCreator = await readFile('components/manager/ViewCreator.bs', 'utf8');
assert.match(playerView, /if m\.closed or m\.top\.state <> MediaPlaybackState\.PLAYING or not endIsNear\(\) then return[^]*?m\.top\.endReached = true\s+m\.top\.control = VideoControl\.STOP/, 'Only a title still playing near its end is stopped there');
assert.match(viewCreator, /state = MediaPlaybackState\.STOPPED and m\.view\.endReached = true/, 'That stop counts as finished');
assert.match(viewCreator, /if m\.view\.recovering = true then return\s+m\.global\.queueManager\.callFunc\("clear"\)/, 'An error clears the queue only when nothing retries');
assert.match(playerView, /m\.top\.recovering = isValid\(m\.liveChannel\)[^]*?if action <> "fail"\s+m\.top\.recovering = true/, 'A retry says so before it stops the player');
process.stdout.write('PASS: early end and retry wiring (4 checks)\n');

// Back sets aside a load still out, and one held by the start delay, so neither plays behind the
// closed player; only a closing player's load stops the Silo playing it opened
const dropPending = playerView.match(/sub dropPendingPlayback\([^]*?end sub/)[0];
assert.match(dropPending, /stopHeldStart\(\)\s+abandonLoad\(true\)\s+m\.top\.findNode\("switchTimer"\)\.control = TimerControl\.STOP\s+m\.channelSwitch = invalid/, 'A closing player stops a held start, sets aside any load and ends a channel switch');
assert.match(dropPending, /if m\.loadInFlight and not isValidAndNotEmpty\(m\.top\.PlaySessionId\) then m\.suppressStopReport = true/, 'A player closed before its first stream reports no stop');
for (const closer of ['stopAsViewer', 'openGuide']) {
    assert.match(playerView.match(new RegExp(`sub ${closer}\\([^]*?end sub`))[0], /dropPendingPlayback\(\)[^]*?callFunc\("clear"\)/, `${closer} calls off pending playback before it clears the queue`);
}
assert.match(playerView, /sub abandonLoad\(closing = false as boolean\)\s+if closing\s+m\.closed = true\s+m\.startDelayTimer\.control = "stop"\s+m\.startHeld = false/, 'Every closing path calls off the start delay');
assert.match(playerView, /sub onStartDelayElapsed\(\)[^]*?if not m\.startHeld or m\.loadInFlight then return/, 'A delay that fires after the player closed starts nothing');
assert.match(playerView, /sub replaceLoadTask\(\)\s+previous = m\.LoadMetaDataTask\s+abandonLoad\(\)/, 'A load a newer one replaces leaves the playing to it');
assert.match(playerView, /if closing then releaseLoadOnClose\(previous\)\s+previous\.abandoned = true/, 'The task hears whether the player is closing before it is set aside');
const releaseSilo = videoLoader.match(/sub releaseAbandonedSiloSession\([^]*?end sub/)[0];
assert.match(releaseSilo, /if not isSiloServer\(server\.serverUrl\) then return[^]*?else\s+if not isSiloServer\(\) then return/, 'Only a Silo playing is stopped, on the server the stop goes to');
assert.match(releaseSilo, /silo\.UnplayedStopTicks\(sessionId, m\.top\.playedTo\)/, 'The stop keeps the place played to');
assert.match(playerView, /sub stopHeldStart\(\)[^]*?m\.suppressStopReport = true[^]*?if not playsFromSilo\(\) then return[^]*?silo\.UnplayedStopTicks\(m\.top\.PlaySessionId, m\.playedTo\)/, 'A start the delay held is stopped on Silo');
assert.match(playerView.match(/sub runLoad\(\)[^]*?end sub/)[0], /if m\.endedOnServer or m\.closed then return/, 'Nothing loads into a closed player');
assert.match(videoLoader, /getAdditionalPartsForPlayback\(video\.id, serverData\)\s+'[^\n]*\s+if m\.top\.abandoned\s+video\.content = invalid\s+return\s+end if/, 'A load set aside edits no queue');
assert.match(videoLoader, /if m\.top\.abandoned\s+video\.content = invalid\s+return\s+end if\s+m\.playbackInfo = getPlaybackInfo\(/, 'nor asks for playback');
assert.match(videoLoader, /if not m\.top\.abandoned then m\.top\.content = \[loaded\]\s+'[^]*?if m\.top\.abandoned\s+releaseAbandonedLiveStream/, 'A player that closed as the content came still has it released');
assert.match(releaseSilo, /if silo\.TakenOver\(sessionId, m\.top\.loadClaim\) then return/, 'A new player keeps the session it replans');
process.stdout.write('PASS: closing player sets its load aside (16 checks)\n');

// Picking an episode from the player's browser reports the old one stopped and resumes the pick
const episodePick = playerView.match(/sub onEpisodePicked\([^]*?end sub/)[0];
assert.match(episodePick, /ReportPlayback\("stop"\)\s+m\.top\.unobserveField\("state"\)/, 'Switching episodes reports the old one stopped before the state observer comes off');
assert.match(episodePick, /startingPoint = episodeBrowser\.ResumeTicks\(episode\)[^]*?callFunc\("push", episode\)/, 'The picked episode carries its resume point into the queue');
assert.match(await readFile('source/utils/buttonLayout.bs', 'utf8'), /id: "episodes", nodeId: "showEpisodes"/, 'The player offers the Episodes button');
assert.match(await readFile('components/video/OSD.bs', 'utf8'), /buttonLayout\.OsdCandidates\(m\.top\.hasChapters, m\.top\.hasEpisodes, m\.top\.hasSubtitles, m\.top\.hasPeople, m\.top\.canFavorite, m\.top\.hasQueue\)/, 'from the same list the settings preview draws');
assert.match(await readFile('source/utils/buttonLayout.bs', 'utf8'), /id: "chapters"[^]*?id: "episodes"[^]*?id: "subtitles"/, 'Episodes sits between Chapters and Subtitles in Player Buttons');
// Every setting that changes how subtitles look shows on the Player preview, and the style rows reach their own screen
const settingsScreen = await readFile('components/settings/settings.bs', 'utf8');
const previewTable = settingsScreen.match(/function previewSceneTable\(\)[^]*?end function/)[0];
const subtitleLooks = [...(await readFile('settings/settings.json', 'utf8')).matchAll(/"settingName": "(playback\.subs\.(?:custom|style\.\w+))"/g)].map(match => match[1]);
assert.ok(subtitleLooks.length >= 22, 'The subtitle style settings are found');
for (const key of subtitleLooks) assert.ok(previewTable.includes(`"${key}": "player"`), `${key} shows on the Player preview`);
// The skip button, the end of episode settings and the paused description show on the Player
// preview, which pins its prompts where the player does
for (const key of ['playback.mediasegments.intro', 'playback.mediasegments.outro', 'playback.mediasegments.countdown', 'playback.nextupbehavior', 'playback.nextuptimeout', 'playback.showNextAirDate', 'playback.replaceskipoutrowithnextup', 'playback.trickplay.pauseWhileScrubbing', 'playback.showDescriptionOnPause']) {
    assert.ok(previewTable.includes(`"${key}": "player"`), `${key} shows on the Player preview`);
}
assert.match(await readFile('source/utils/settingsSync.bs', 'utf8'), /\{ pluginKey: "showDescriptionOnPause", rokuKey: "playback\.showDescriptionOnPause", type: "bool" \}/, 'Show Description on Pause syncs with the server profile');
assert.ok(previewTable.includes('"ui.theme.mediaBarLayout": "home"') && previewTable.includes('"ui.theme.screenLayouts": "details"'), 'Each theme layout switch previews its own screen');
{
  const syncSource = await readFile('source/utils/settingsSync.bs', 'utf8');
  for (const [pluginKey, type] of [['mediaBarNewReleaseKinds', 'direct'], ['mediaBarNewMovieDays', 'intToStr'], ['mediaBarNewMovieDetail', 'bool'], ['mediaBarFollowedFirst', 'bool']]) {
    assert.ok(syncSource.includes(`{ pluginKey: "${pluginKey}", rokuKey: "ui.home.${pluginKey}", type: "${type}" }`), `${pluginKey} syncs with the other clients`);
  }
}
const playerPreviewSource = await readFile('components/settings/SettingsPlayerPreview.bs', 'utf8');
for (const name of ['OVERLAY_EDGE', 'OVERLAY_BOTTOM', 'SKIP_PROMPT_TOP']) {
    assert.equal(playerPreviewSource.match(new RegExp(`^const ${name} = (\\d+)`, 'm'))[1], playerView.match(new RegExp(`^const ${name} = (\\d+)`, 'm'))[1], `The preview's ${name} is the player's`);
}
const styleRows = settingsScreen.match(/Left\(item\.settingName \?\? "", (\d+)\) = "(playback\.subs\.style\.)"/);
assert.equal(Number(styleRows[1]), styleRows[2].length, 'The style rows are matched on their whole prefix');
const episodeOverlay = await readFile('components/video/EpisodeBrowserOverlay.bs', 'utf8');
const episodeOverlayXml = await readFile('components/video/EpisodeBrowserOverlay.xml', 'utf8');
assert.match(episodeOverlayXml, /<DetailTabBar id="seasonBar" visible="false" escapeLeft="true" \/>/, 'The episode browser picks seasons on the shared tab bar');
assert.match(episodeOverlayXml, /id="scrim"[^>]*color="#0000008A"/, 'The episode browser dims the video like the other dialogs');
assert.doesNotMatch(episodeOverlay, /Press BACK to close/, 'The episode browser has no close hint');
assert.match(episodeOverlay, /requestMarker[^]*?pillSize = "compact"/, 'The episode browser rows carry their anime markers');
assert.match(playerView, /m\.episodeOverlay\.logoUri = osdLogo\.uri/, 'The episode browser header is the series logo');
process.stdout.write('PASS: episode browser wiring (9 checks)\n');
const chapterOverlay = await readFile('components/video/ChapterListOverlay.bs', 'utf8');
assert.match(chapterOverlay, /key = KeyCode\.LEFT[^]*?m\.focusIndex--[^]*?key = KeyCode\.RIGHT[^]*?m\.focusIndex\+\+/, 'The chapter row moves with Left and Right');
assert.doesNotMatch(chapterOverlay, /KeyCode\.(UP|DOWN)/, 'Up and Down stay in the chapter row');
assert.match(chapterOverlay, /return key <> KeyCode\.PLAY/, 'Play and pause still reach the player under the chapter row');
assert.match(chapterOverlay, /visual\.thumb\.uri = "" and visual\.thumbUrl <> "" and i >= m\.scrollCol - THUMB_MARGIN/, 'Chapter images load only near the visible cards');
assert.match(playerView, /thumbUrl: chapterImageURL\(m\.top\.id, i, m\.chapters\[i\]\.LookupCI\("ImageTag"\), serverBase, authToken\)/, 'Each chapter card gets its image from the item it plays');
assert.match(await readFile('components/details/ModernItemDetails.bs', 'utf8'), /chapterImageURL\(itemId, i, ch\.LookupCI\("ImageTag"\), serverBase, authToken\)/, 'Modern builds chapter images with the same helper as the player');
assert.match(chapterOverlay, /createChild\("ScrollingLabel"\)[^]*?if focused then repeatCount = -1/, 'A long chapter name scrolls on the focused card only');
process.stdout.write('PASS: chapter row wiring (7 checks)\n');
const osdFile = await readFile('components/video/OSD.bs', 'utf8');
assert.match(osdFile, /sub resetFocusToDefaultButton\(\)[^]*?else\s+focusOnSeekbar\(\)/, 'The controls open on the seek bar, as Core\'s do');
assert.match(osdFile, /sub moveAlongRow\([^]*?focusControlGroup\("secondary", 0\)/, 'Right runs from the transport buttons onto the rest of the row');
assert.match(playerView, /if key = KeyCode\.OK\s+if not stateAllowsOSD\(\) then return true\s+handleVideoPlayPauseAction\(\)\s+showOSD\(\)/, 'OK with the controls hidden plays or pauses and brings them up');
assert.match(playerView, /openControlMenu\("showSpeedMenu"[^]*?openControlMenu\("showQualityMenu"/, 'Speed and Bitrate open in the track pickers\' panel');
assert.match(await readFile('components/manager/ViewCreator.bs', 'utf8'), /callFunc\("showControlsOn", "showAudioMenu"\)[^]*?callFunc\("showControlsOn", "showSubtitleMenu"\)/, 'The audio and subtitle pickers hand back to their buttons');
process.stdout.write('PASS: player controls wiring (5 checks)\n');

// Every row on the Calendar screen that the calendar draws moves the preview to it, week start on the month
// grid. The release types are shared with the Upcoming Movies row and the select action only acts on a
// press, so those leave it alone. Card image only shows for the style that draws it
const findCalendarPage = (nodes) => {
    for (const node of nodes) {
        if (node.requires === 'calendar' && node.children) return node;
        const found = node.children && findCalendarPage(node.children);
        if (found) return found;
    }
    return null;
};
const calendarRows = findCalendarPage(JSON.parse(await readFile('settings/settings.json', 'utf8'))).children.filter(row => row.settingName);
assert.ok(calendarRows.length >= 17, 'The Calendar settings are found');
for (const { settingName } of calendarRows) {
    const shared = settingName.startsWith('calendar.radarr.show') || settingName === 'calendar.selectAction';
    assert.equal(previewTable.includes(`"${settingName}": "calendar"`), !shared, `${settingName} ${shared ? 'leaves the preview where it is' : 'shows on the Calendar preview'}`);
}
assert.equal(calendarRows.find(row => row.settingName === 'calendar.imageType').requires, 'setting:calendar.style=countdown', 'Card image only shows with the Countdown style');
process.stdout.write(`PASS: calendar preview scenes (${calendarRows.length + 2} checks)\n`);

// The library rows move the preview to the library copy, the music style stays put, the chip comes
// last, and the copy never takes focus, runs the loading spinner or writes anything global
const libraryRows = ['ui.library.style', 'ui.library.groupItemsIntoCollections', 'ui.library.showMediaDetails', 'ui.library.cardTitles', 'ui.library.showBackdrops', 'libraryPosterOrientation'];
for (const key of libraryRows) assert.ok(previewTable.includes(`"${key}": "library"`), `${key} shows on the Library preview`);
assert.ok(previewTable.includes('"ui.library.musicStyle": "library"'), 'The music library style draws the music library on the same scene');
assert.match(settingsScreen, /if sceneId = "library" then shown = m\.hasVideoLibrary or m\.hasMusicLibrary/, 'The chip shows with a video or a music library');
assert.match(settingsScreen, /const PREVIEW_SCENES = \[[^\]]*"calendar", "library"\]/, 'The Library chip comes last, after Calendar');
const libraryCopy = await readFile('components/settings/SettingsLibraryPreview.bs', 'utf8') + await readFile('components/settings/settingsMusicPreview.bs', 'utf8');
assert.doesNotMatch(libraryCopy, /setFocus|takeFocus|LoadingSpinner|m\.global\.\w+\s*=|addFields|callFunc\("(?:pushScene|popScene)/, 'The library copies take no focus and change nothing global');
const musicRows = await readFile('components/settings/SettingsMusicTask.bs', 'utf8');
assert.doesNotMatch(musicRows, /AlbumArtists|"MusicArtist"|IsFavorite/, 'The music copies only ask for the rows their first screen shows');
// An assocarray field nobody set reads back as invalid on the device, so the copy falls back to an empty page while it loads
assert.match(libraryCopy, /page = m\.top\.page \?\? \{\}/, 'The library copy draws its loading state without a page');
process.stdout.write(`PASS: library preview scene (${libraryRows.length + 6} checks)\n`);

const animeTask = await readFile('components/anime/AnimeMarkersTask.bs', 'utf8');
assert.equal((animeTask.match(/labelStyle = body\.LookupCI\("labelStyle"\)|labelStyle: body\.LookupCI\("labelStyle"\)/g) || []).length, 2, 'Both marker answers carry the admin\'s label style');
process.stdout.write('PASS: anime marker label style (1 check)\n');

// A custom subtitle track downloads on the task's own thread, never in an observer the render thread runs
const captionTask = await readFile('components/captionTask.bs', 'utf8');
const loadTrack = captionTask.match(/sub loadTrack\(\)[^]*?end sub/)[0];
assert.match(captionTask, /m\.top\.functionName = "loadTrack"/, 'The caption task runs its download as a task');
assert.doesNotMatch(captionTask, /[^c]GetToString\(\)/, 'No caption download waits on the server');
assert.equal((captionTask.match(/CreateObject\("roUrlTransfer"\)/g) || []).length, (loadTrack.match(/CreateObject\("roUrlTransfer"\)/g) || []).length, 'The caption transfer is only made inside the task');
process.stdout.write('PASS: caption download wiring (3 checks)\n');

// Media results reach the screen before people, which get their own request with a limit
const itemsSearch = (await readFile('source/api/Items.bs', 'utf8')).match(/function searchViaItems\([^]*?end function/)[0];
assert.doesNotMatch(itemsSearch, /persons/i, 'The items search no longer waits on people');
const searchTask = await readFile('components/search/SearchTask.bs', 'utf8');
assert.match(searchTask, /people = startPeopleSearch\(query\)[^]*?searchMedia\(query, m\.top\.liveTv\)[^]*?publishSearchResults\(results, query, requestToken, false, seerrOut\)[^]*?peopleSearchResults\(people, PEOPLE_TIMEOUT_MS - clock\.TotalMilliseconds\(\)\)/, 'People start before the media search, media is published first and the late wait is bounded');
process.stdout.write('PASS: search people wiring (2 checks)\n');

// Search keeps its spinner up while Seerr is still out, and says so
const searchResultsSource = await readFile('components/search/SearchResults.bs', 'utf8');
assert.match(searchResultsSource, /if results\.isComplete or isValidAndNotEmpty\(chainLookup\(results, "items"\)\) then stopLoadingSpinner\(\)/, 'An empty library answer leaves the spinner up until the search is done');
assert.match(searchResultsSource, /showStillSearching\(results\.seerrPending = true\)/, 'The Still searching line follows the pending Seerr search');
assert.equal((searchTask.match(/publishSearchResults\(results, query, requestToken, false, seerrOut\)/g) || []).length, 2, 'Both the single and the merged search say whether Seerr is still out');
process.stdout.write('PASS: search still searching wiring (3 checks)\n');

// Modern and Classic list every collection a film is in
const parentCollection = extrasTask.match(/sub loadParentCollection\([^]*?end sub/)[0];
assert.doesNotMatch(parentCollection, /^\s*return\s*$/m, 'The extras task keeps going after the first collection');
assert.match(await readFile('components/extras/ExtrasRowList.bs', 'utf8'), /for each collectionNode in parentCollectionNodes/, 'Classic draws a row per collection');
assert.match(await readFile('components/details/ModernItemDetails.bs', 'utf8'), /label: tr\("Collections"\), kind: "collections"/, 'Modern puts more than one collection under a Collections tab');
process.stdout.write('PASS: parent collections wiring (3 checks)\n');

// A collection's playlist sorts, each collection row leads with its collection, and a show looks its collections up
assert.match(await readFile('components/details/detailCollectionHost.bs', 'utf8'), /function collectionQueue\(\) as object\s+return collectionSort\.Apply\(collectionPlaylist\(collectionMembers\(\)\)/, 'Play, Shuffle and the playlist rows all follow the order picked');
assert.match(parentCollection, /parentNode\.appendChild\(collectionCard\(collection\)\)\s+for each item in/, 'Each collection row leads with the collection itself');
assert.match(extrasTask, /itemKind = "series"\) and not hidden\.DoesExist\("collections"\) then loadParentCollection/, 'A show looks up the collections it is in');
assert.match(extrasTask, /seerrMissingCollection\.SlotByRelease\(library, missing\)/, 'A collection\'s own page slots its missing titles in by release');
assert.match(await readFile('components/details/SpotlightItemDetails.bs', 'utf8'), /itemType = "series"\) and detailSectionLayout\.Shows\("collections"\)\) then return/, 'So does Spotlight');
assert.match(await readFile('components/details/ModernItemDetails.bs', 'utf8'), /TAB_RANK_STUDIOS = 5\n[^]*?TAB_RANK_PLAYLIST = 6\nconst TAB_RANK_CHAPTERS = 7/, 'Modern puts the Playlist tab after Studios and before Chapters');
assert.match(await readFile('components/details/SpotlightCards.bs', 'utf8'), /items = s\.collectionQueue[^]*?headerAction: \{ label: s\.collectionSortLabel \}/, 'Spotlight\'s playlist order lists the sorted queue under a sort button');
assert.match(await readFile('source/utils/nouveauLayout.bs', 'utf8'), /NOUVEAU_SECTION_EXTRAS\)\s+if state\.parentCollectionCount > 0 and state\.itemType <> "boxset" then sections\.push\(NOUVEAU_SECTION_PARENT_COLLECTIONS\)\s+if IncludesDiscovery/, 'Nouveau puts the collection rails after the extras and before discovery, never on a collection');
process.stdout.write('PASS: collection sort wiring (8 checks)\n');

// Only the screens that gather a collection's cast and crew ask for the people in its titles
assert.match(await readFile('components/extras/LoadCollectionsTask.bs', 'utf8'), /if m\.top\.withPeople then fields \+= ",People"/, 'A collection page asks for People only when told to');
assert.match(await readFile('components/details/NouveauItemDetails.bs', 'utf8'), /if isCollection\(\)\s+loadCollectionMembers\(\)\s+return/, 'Nouveau loads a collection without the people');
assert.match(await readFile('components/details/StageItemDetails.bs', 'utf8'), /loadCollectionMembers\(detailSectionLayout\.Shows\("cast"\) or detailSectionLayout\.Shows\("crew"\)\)/, 'Stage asks for them while the cast or crew shows');
process.stdout.write('PASS: collection people wiring (3 checks)\n');

const episodeCardRules = minimalistRulesFile.match(/function EpisodeCards\([^]*?end function/)[0];
assert.match(episodeCardRules, /seriesThumbs = UsesSeriesThumbnails\(\)\s+context = activeImageContext\(\)\s+for each episode/, 'A whole season shares one thumbnail and image-context lookup');
assert.match(episodeCardRules, /describe = withDetails and not mediaDescription\.Hidden\("Episode", seerrOnly\)\s+lines = describe \? 2 : 0/, 'An episode card keeps lines under its title only for a description, which still follows Hide Description');
assert.match(episodeCardRules, /progress: withDetails \? chainLookupReturn\(json, "UserData\.PlayedPercentage", 0\) : 0,\s+runtime: \(withDetails and ticks > 0\) \? getFormattedRuntime\(ticks\) : "",\s+info: describe \? chainLookupReturn\(json, "Overview", ""\) : "",/, 'Without details it leaves out the runtime and progress, and the runtime rides on the still apart from the description');
assert.match(minimalistRulesFile, /function ShowsEpisodeDetails\(\) as boolean\s+return moonfinPlugin\.ParseBoolSetting\(chainLookupReturn\(sessionNow\(\), "user\.settings\.`ui\.itemdetail\.minimalistEpisodeDetails`", false\), false\)/, 'Minimalist Episode Details is off unless it was turned on');
assert.match(await readFile('components/details/MinimalistItemDetails.bs', 'utf8'), /minimalistRules\.EpisodeCards\(m\.railCards, MINIMALIST_CARD_WIDTH, currentId, m\.top\.seerrOnly, minimalistRules\.ShowsEpisodeDetails\(\), startId\)/, 'Minimalist shows episode details only with it on');
assert.match(await readFile('components/details/StageItemDetails.bs', 'utf8'), /minimalistRules\.EpisodeCards\(episodes, card\.width, currentId, m\.top\.seerrOnly, true, startId\)/, 'Stage always shows them');
for (const [file, parent] of [['PremiereItemDetails', 'StageItemDetails'], ['QuickLookItemDetails', 'PremiereItemDetails'], ['FrostItemDetails', 'StageItemDetails'], ['LayoutItemDetails', 'StageItemDetails']]) {
    assert.match(await readFile(`components/details/${file}.xml`, 'utf8'), new RegExp(`<component name="${file}" extends="${parent}"`), `and so does ${file}, through ${parent}`);
}
assert.match(settingsConfig, /"title": "Minimalist Episode Details",\s+"description": "[^"]+",\s+"settingName": "ui\.itemdetail\.minimalistEpisodeDetails",\s+"glyph": "[a-z_]+",\s+"type": "bool",\s+"default": "false"/, 'The setting is a switch that starts off');
assert.match(await readFile('source/utils/settingsSync.bs', 'utf8'), /\{ pluginKey: "minimalistEpisodeDetails", rokuKey: "ui\.itemdetail\.minimalistEpisodeDetails", type: "bool" \}/, 'and it syncs with the server');
assert.match(enTemplate, /<source>Minimalist Episode Details<\/source>[^]*?<source>Show each episode&apos;s description, runtime and progress on Minimalist&apos;s episode cards\.<\/source>/, 'and has English entries to translate from');
process.stdout.write('PASS: Minimalist Episode Details (12 checks)\n');

// The row's sync keys, layout slot and strict filter live in files the harness cant load
// whole, so they are checked where they are declared.
const settingsSyncSource = await readFile('source/utils/settingsSync.bs', 'utf8');
assert.match(settingsSyncSource, /\{ pluginKey: "seasonalRowEnabled", rokuKey: "seasonal\.row\.enabled", type: "bool" \}/, 'The seasonal switch syncs as a bool');
assert.match(settingsSyncSource, /\{ pluginKey: "seasonalRowCountry", rokuKey: "seasonal\.row\.country", type: "direct" \}/, 'The seasonal country syncs as text');
assert.match(settingsSyncSource, /\{ pluginKey: "seasonalRowHiddenHolidays", rokuKey: "seasonal\.row\.hiddenHolidays", type: "jsonArray" \}/, 'The hidden holidays sync as a list');
assert.match(settingsSyncSource, /\{ pluginKey: "seasonalRowAllYear", rokuKey: "seasonal\.row\.allYear", type: "bool" \}/, 'Show All Year syncs as a bool');
assert.match(settingsSyncSource.match(/function GetRowToggleMappings\([^]*?end function/)[0], /"rewatch", "seasonal"/, 'The pulled layout drives the seasonal switch');
const rowLayoutSource = await readFile('source/utils/homeRowLayout.bs', 'utf8');
assert.match(rowLayoutSource, /\{ id: "nextup", label: "Next Up" \},\s*\{ id: "seasonal", label: "Seasonal Row" \}/, 'An unarranged seasonal row sits after Next Up');
assert.match(rowLayoutSource, /seasonal: "seasonal\.row\.enabled"/, 'The seasonal row answers to its own switch');
assert.match(rowLayoutSource.match(/function IsEnabled\([^]*?end function/)[0], /if id = "seasonal" or id = "mdblist_watching_now" then return homeRowLayout\.LegacySwitchOn\(id\)/, 'A layout without the seasonal or watching now row leaves it to the old switch');
assert.match(rowLayoutSource.match(/function RowToggleOn\([^]*?end function/)[0], /available = homeRowLayout\.ExternalRowAvailable\(sectionKey\)\s+if isValid\(available\) then return available/, 'An external row is offered and built while the server can fill it, not by a switch');
assert.match(settingsSyncSource.match(/function HomeSectionsPayload\([^]*?end function/)[0], /not homeRowLayout\.IsExternalRow\(id\) and not homeRowLayout\.RowToggleOn\(id, toggles\)/, 'An external row goes over as it\'s set, even while the server can\'t fill it');
assert.match(settingsSyncSource, /\{ pluginKey: "mdblistApiKey", rokuKey: "plugin\.mdblist\.apiKey", type: "direct", skipRegistry: true, receiveOnly: true \}/, 'The MDBList key is only read');
assert.match(await readFile('components/settings/settings.bs', 'utf8'), /profile\.Append\(settingsSync\.LegacyRowSwitches\(\)\)/, 'The old row switches follow the layout for older app versions');
const loadItemsSource = await readFile('components/home/LoadItemsTask.bs', 'utf8');
assert.match(loadItemsSource, /if isOutsideTitlesRow\(itemsToLoad\)\s+m\.top\.content = withLabels\(parentalControls\.WithoutUnratedOrBlockedItems\(/, 'Chart rows drop unrated titles once a rating is blocked');
assert.match(loadItemsSource.match(/function isOutsideTitlesRow\([^]*?end function/)[0], /startsWith\("plugindynamic:"\)/, 'Rows the plugin proxies count as chart rows');
assert.match(loadItemsSource, /records = withoutBlockedCachedItems\(homeCache\.ReadRows\(/, 'Saved rows go through the parental filter before Home shows them');
assert.match(loadItemsSource.match(/function withoutBlockedCachedItems\([^]*?end function/)[0], /isOutsideTitlesRow\(record\.id\)\s+record\.items = parentalControls\.WithoutUnratedOrBlockedItems\([^]*?WithoutBlockedItems\(record\.items\)/, 'Saved chart rows get the strict filter and the rest the usual one');
assert.match(loadItemsSource, /startsWith\("seerr_"\)\s+m\.top\.content = parentalControls\.WithoutBlockedItems\(/, 'Seerr rows keep the usual filter');
assert.match(loadItemsSource.match(/function loadSeasonalRow\([^]*?end function/)[0], /WithoutBlockedItems\(owned\)[^]*?WithoutUnratedOrBlockedItems\(suggestions\)/, 'Owned titles keep the usual filter and suggestions the strict one');
assert.match(loadItemsSource.match(/function loadSeasonalRow\([^]*?end function/)[0], /seasonalRow\.ALL_YEAR_SETTING, false\) then params\.allYear = "true"/, 'Show All Year asks the plugin for a row outside the holiday dates');
assert.match(await readFile('components/home/LoadItemsTask.xml', 'utf8'), /<field id="rowKey" type="string"/, 'The row task reports which holiday it loaded');
assert.match(await readFile('components/settings/settings.bs', 'utf8'), /settingName = seasonalRow\.ALL_YEAR_SETTING then m\.homeRowsSwitched = true/, 'Switching Show All Year lays Home out again');
process.stdout.write('PASS: seasonal row wiring (14 checks)\n');

// After Hours opens after seven presses of Version, and every sprite, image and sound it names by
// string ships in the package
const aboutScreen = await readFile('components/settings/settings.bs', 'utf8');
assert.match(aboutScreen, /title: "Version",[^}]*afterHours: true/, 'The Version row in About counts presses toward After Hours');
assert.match(aboutScreen, /if isValid\(selectedItem\.afterHours\)\s+pressVersion\(\)/, 'and OK on it is a press');
const arcadeKit = await readFile('components/afterHours/arcadeKit.bs', 'utf8');
const arcadeArt = [...arcadeKit.match(/function ahArtTable\(\)[^]*?end function/)[0].matchAll(/^\s+(\w+): \[/gm)].map((match) => match[1]);
const arcadeFiles = await Promise.all(['bufferRun.bs', 'fastForward.bs', 'cableCrawl.bs', 'caseStack.bs', 'pixelPurge.bs', 'AfterHours.bs'].map((name) => readFile(`components/afterHours/${name}`, 'utf8')));
const arcadeImages = [arcadeKit, ...arcadeFiles].join('\n').matchAll(/ahImage\([^,]+, "(\w+)",|AH_ART \+ "(\w+)\.webp"/g);
const afterHoursImages = [...arcadeArt, ...[...arcadeImages].map((match) => match[1] ?? match[2]),
    ...['buffer-run', 'fast-forward', 'cable-crawl', 'case-stack', 'pixel-purge'].map((id) => `thumb_${id}`),
    ...['blue', 'purple', 'coral'].map((color) => `marquee_${color}`),
    ...[0, 1, 2].flatMap((tone) => [0, 1, 2, 3, 4, 5].map((seed) => `block${tone}${seed}`)), 'keyframe1', 'keyframe2', 'keyframe3'];
const castSprites = [...(await readFile('source/utils/afterHours.bs', 'utf8')).match(/function Cast\(id as string\)[^]*?end function/)[0].matchAll(/\["(\w+)", "/g)].map((match) => match[1]);
assert.equal(castSprites.length, 31, 'How to play lists every enemy, obstacle and powerup');
for (const name of [...afterHoursImages, ...castSprites]) await access(`images/afterHours/${name}.webp`);
for (const name of castSprites) assert.ok(arcadeArt.includes(name), `${name} is in the sprite table`);
const arcade = await readFile('components/afterHours/AfterHours.bs', 'utf8');
for (const [, name] of arcade.match(/function soundLengths\(\)[^]*?end function/)[0].matchAll(/(\w+): \d+/g)) await access(`sounds/afterHours/${name}.wav`);
await access('sounds/afterHours/menu-loop.mp3');
assert.match(arcade, /const AH_VOICES = 4/, 'After Hours plays four sounds at most, since the firmware refuses a sixth');
assert.match(arcade.match(/sub showMenu\(\)[^]*?end sub/)[0], /warmDemo\(\)/, 'The menu demo starts a couple of seconds into a run');
assert.match(await readFile('bsconfig.json', 'utf8'), /"sounds\/\*\*\/\*\.\*"/, 'The sounds folder ships');
process.stdout.write(`PASS: After Hours wiring (${afterHoursImages.length} images)\n`);

// Watching Now row wiring
assert.match(settingsSyncSource, /\{ pluginKey: "mdblistWatchingNowEnabled", rokuKey: "mdblist\.watchingnow\.enabled", type: "bool" \}/, 'The watching now switch syncs as a bool');
assert.match(settingsSyncSource.match(/function GetRowToggleMappings\([^]*?end function/)[0], /"mdblist_watching_now"/, 'The pulled layout drives the watching now switch');
assert.match(rowLayoutSource, /\{ id: "mdblist_watching_now", label: "Watching on MDBList" \}/, 'The catalogue offers the watching now row');
assert.match(rowLayoutSource, /mdblist_watching_now: "mdblist\.watchingnow\.enabled"/, 'The watching now row answers to its own switch');
assert.match(loadItemsSource.match(/function loadWatchingNowRow\([^]*?end function/)[0], /WithoutUnratedOrBlockedItems\(results\)/, 'Watching now row applies unrated and blocked filters');
assert.match(loadItemsSource.match(/function loadWatchingNowRow\([^]*?end function/)[0], /APIRequest\("\/Moonfin\/MdbList\/WatchingNow", \{ profile: "tv" \}\)/, 'Watching now asks with the tv profile');
assert.match(loadItemsSource.match(/function customRowCard\([^]*?end function/)[0], /if not isValidAndNotEmpty\(tmdbId\) and not isValidAndNotEmpty\(imdbId\) then return invalid/, 'Chart titles with only an IMDb id keep their card');
const watchingNowRows = await readFile('components/home/HomeRows.bs', 'utf8');
assert.match(watchingNowRows.match(/sub onWatchingNowRefreshFired\([^]*?end sub/)[0], /kidsMode\.Enabled\(\) or /, 'Kids Mode stops the watching now refresh');
assert.match(watchingNowRows.match(/sub onWatchingNowRefreshFired\([^]*?end sub/)[0], /activeScene\.isSubType\("VideoPlayerView"\) then return/, 'The watching now refresh waits out the video player, as in Core');
assert.match(watchingNowRows.match(/sub updateCustomDynamicRowItems\([^]*?end sub/)[0], /if homeRowIndexById\(rowId\) >= 0\s+finishIfAllRowsIn\(\)\s+return/, 'A failed or empty refresh keeps the watching now cards up, as in Core');
assert.match(loadItemsSource.match(/function loadWatchingNowRow\([^]*?end function/)[0], /customRowCard\(item, \{\}\)/, 'Watching now cards are outside titles, as in Core');
assert.match(await readFile('components/home/HomeRows.bs', 'utf8'), /m\.top\.rowTitleComponentName = "HomeRowTitle"/, 'Home rows draw their titles with the row title component');
assert.match(await readFile('source/utils/misc.bs', 'utf8'), /if isSeerrFilterRow\(rowId\) or inArray\(\["mdblist_watching_now", "watch_parties", "studios", "audio", "resumeaudio"\], rowId\) then return false/, 'Watching now keeps its wide cards in modern rows, as do Watch Parties, Seerr\'s browse rows, Studios and audio rows');
assert.match((await readFile('components/settings/settings.bs', 'utf8')).match(/sub dismissPanel\([^]*?end sub/)[0], /if m\.homeRowsSwitched = true[^]*?behind\.callFunc\("reload"\)/, 'Closing settings reloads Home after a row is switched on or off');
process.stdout.write('PASS: watching now row wiring (15 checks)\n');

// Home stays loaded behind Settings, so every setting that decides which rows Home builds, or what
// goes in them, has Settings tell Home to build its rows again when it closes
const reloadSettings = await readFile('components/settings/settings.bs', 'utf8');
const quotedNames = (name) => [...homeRowLayoutFile.match(new RegExp(`function ${name}\\([^]*?end function`))[0].matchAll(/"([\w.]+)"/g)].map((match) => match[1]);
const reloadList = quotedNames('ReloadsHome');
const reloadCovered = [...reloadList, ...quotedNames('RowToggles')];
const reloadSettingsTree = JSON.parse(await readFile('settings/settings.json', 'utf8'));
const settingNames = new Set();
const homeRowSections = ['Home Row Toggles', 'IMDb Lists', 'TMDB Lists', 'Seerr Lists', 'Upcoming Calendars'];
const homeRowSettingNames = [];
const sectionsFound = new Set();
(function walk(node) {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    if (node.settingName) settingNames.add(node.settingName);
    if (homeRowSections.includes(node.title) && Array.isArray(node.children)) {
        sectionsFound.add(node.title);
        for (const child of node.children) if (child.settingName) homeRowSettingNames.push(child.settingName);
    }
    Object.values(node).forEach(walk);
})(reloadSettingsTree);
assert.equal(sectionsFound.size, homeRowSections.length, 'Every Home row section is found in settings.json');
for (const name of homeRowSettingNames) assert.ok(reloadCovered.includes(name), `${name} has Home build its rows again`);
for (const name of reloadList) assert.ok(settingNames.has(name), `${name} is a setting in settings.json`);
for (const name of ['onKeyGridSubmit', 'boolSettingChanged']) {
    assert.match(reloadSettings.match(new RegExp(`sub ${name}\\([^]*?^end sub`, 'm'))[0], /if homeRowLayout\.ReloadsHome\(selectedSetting\.settingName\) then m\.homeRowsSwitched = true/, `${name} has Home build its rows again for a Home row setting`);
}
assert.match(reloadSettings.match(/sub applyRadioChoice\([^]*?^end sub/m)[0], /storeRadioChoice\(selectedSetting\.settingName, selectedValue\)/, 'A radio choice is kept the way a theme\'s layout keeps its values');
assert.match(reloadSettings.match(/function storeRadioChoice\([^]*?^end function/m)[0], /if homeRowLayout\.ReloadsHome\(settingName\) then m\.homeRowsSwitched = true/, 'storeRadioChoice has Home build its rows again for a Home row setting');
assert.match(reloadSettings.match(/sub saveHomeRowLayout\([^]*?end sub/)[0], /m\.homeRowsSwitched = true/, 'Saving the Rows layout has Home build its rows again');
assert.match(reloadSettings.match(/sub dismissPanel\([^]*?end sub/)[0], /commitOpenEditor\(\)[^]*?if m\.homeRowsSwitched = true/, 'The Rows editor is saved before Settings decides whether Home builds its rows again');
// A refresh skips a row that was switched off without taking it away, so Settings over another screen asks for a reload
assert.match(reloadSettings.match(/sub dismissPanel\([^]*?end sub/)[0], /if m\.homeRowsSwitched = true[^]*?behind\.callFunc\("reload"\)\s+else[^]*?m\.global\.homeNeedsReload = true\s+end if/, 'Closing Settings over another screen has Home build its rows again once it shows');
assert.match(await readFile('source/Main.bs', 'utf8'), /homeNeedsReload: false,/, 'The pending Home reload starts off');
assert.match(reloadSettings.match(/sub dismissPanel\([^]*?end sub/)[0], /or m\.global\.homeNeedsReload = true\s+m\.homeRowsSwitched = false[^]*?m\.global\.homeNeedsReload = false\s+behind\.callFunc\("reload"\)/, 'A reload a theme pick asked for runs as Settings closes, once');
assert.match(themeApplyFile.match(/sub ApplyTheme\([^]*?end sub/)[0], /m\.global\.homeNeedsReload = true/, 'A theme pick has Home build its rows again in its colors');
const homeShown = (await readFile('components/home/Home.bs', 'utf8')).match(/sub OnScreenShown\([^]*?^end sub/m)[0];
assert.match(homeShown, /needsRowReload = chainLookupReturn\(m\.global, "homeNeedsReload", false\)\s+if needsRowReload then m\.global\.homeNeedsReload = false\s+if not m\.isFirstRun/, 'Home clears the pending reload when it shows, first run included');
assert.match(homeShown, /if needsRowReload[^]*?reload\(\)\s+else if needsPlaybackRefresh[^]*?refresh\(\)/, 'Home builds its rows from scratch for the pending reload instead of refreshing them');
assert.match(homeShown, /else if not _isReturning[^]*?applyRowChrome\(\)\s+else\s/, 'The launch push leaves the rows to the build loadLibraries started, so they are built once');
assert.match(homeShown, /applyRowChrome\(\)\s+else\s[^]*?m\.homeRows\.focusBitmapBlendColor = coreFocusColor\(\)\s+end if/, 'A plain return to Home gives the cursor the focus color back after a theme recolored it');
process.stdout.write(`PASS: Home reload settings wiring (${homeRowSettingNames.length + reloadList.length + 13} checks)\n`);

// A picked collection row asks for its members alone, follows a stored Playlist Order and opens
// a series into its episodes in order when asked
assert.match(loadItemsSource.match(/function loadPickedRow\([^]*?end function/)[0], /else if isStringEqual\(picked\.source, "collections"\)\s+params\.ParentId = itemId\s+items = collectionRowItems\(params, settings\)/, 'A collection is asked for its members without Recursive');
assert.match(loadItemsSource.match(/function collectionRowItems\([^]*?end function/)[0], /\/Moonfin\/Collections\/\$\{params\.ParentId\}\/Order[^]*?Recursive: true,\s+Limit: FLAT_COLLECTION_LIMIT/, 'A stored order reads the collection flat');
assert.match(loadItemsSource.match(/function expandSeriesToEpisodes\([^]*?end function/)[0], /SortBy: "ParentIndexNumber,IndexNumber",\s+SortOrder: "Ascending"/, 'A series opens into its episodes in order');
assert.match(await readFile('settings/settings.json', 'utf8'), /"settingName": "ui\.home\.collectionsRowSortBy"[^]*?"id": "playlistOrder"/, 'Playlist Order is offered for the collection rows');
process.stdout.write('PASS: collection row wiring (4 checks)\n');

// The Collections and Audio rows take their sort and sort order from Row Options, or from another client
const rowSortSettings = JSON.parse(await readFile('settings/settings.json', 'utf8'));
const rowSortSetting = (name) => {
    let found;
    (function walk(node) {
        if (found || !node || typeof node !== 'object') return;
        if (node.settingName === name) found = node;
        else Object.values(node).forEach(walk);
    })(rowSortSettings);
    return found;
};
const optionIds = (name) => rowSortSetting(name).options.map((option) => option.id).join(',');
assert.equal(rowSortSetting('ui.home.collectionsRowSortOrder').default, 'ascending', 'Collections stay ascending until another order is picked');
assert.equal(optionIds('ui.home.collectionsRowSortOrder'), 'ascending,descending', 'Collections offer both orders under the names the plugin syncs');
assert.equal(rowSortSetting('ui.home.audioRowsSortBy').default, 'name', 'Audio goes by name until another sort is picked, like Core');
assert.equal(optionIds('ui.home.audioRowsSortBy'), 'name,dateAdded,premiereDate,runtime,random', 'Audio offers the sorts Core offers, under the names the plugin syncs');
assert.equal(rowSortSetting('ui.home.audioRowsSortOrder').default, 'ascending', 'Audio goes ascending until another order is picked, like Core');
assert.equal(optionIds('ui.home.audioRowsSortOrder'), 'ascending,descending', 'Audio offers both orders');
const rowOptionGroups = (await readFile('components/settings/settings.bs', 'utf8'));
assert.match(rowOptionGroups, /title: "AUDIO", settings: takeSettings\(configTree, \["ui\.home\.displayAudioRows", "ui\.home\.audioRowsSortBy", "ui\.home\.audioRowsSortOrder"\]\)/, 'The audio sort settings sit under the Audio row in Row Options');
assert.match(rowOptionGroups, /title: "COLLECTIONS", settings: takeSettings\(configTree, \["ui\.home\.displayCollectionsRows", "ui\.home\.collectionsRowSortBy", "ui\.home\.collectionsRowSortOrder",/, 'The Collections sort order sits under its sort in Row Options');
for (const [pluginKey, rokuKey] of [['collectionsRowSortOrder', 'ui.home.collectionsRowSortOrder'], ['audioRowsSortBy', 'ui.home.audioRowsSortBy'], ['audioRowsSortOrder', 'ui.home.audioRowsSortOrder']]) {
    assert.ok(settingsSyncSource.includes(`{ pluginKey: "${pluginKey}", rokuKey: "${rokuKey}", type: "direct" }`), `${rokuKey} syncs with the plugin as ${pluginKey}`);
}
assert.match(loadItemsSource.match(/function collectionRowItems\([^]*?end function/)[0], /params\.SortBy = rowSortByParam\(sortBy\)\s+params\.SortOrder = rowSortOrderParam\(getStringSetting\(settings, "ui\.home\.collectionsRowSortOrder", "ascending"\)\)/, 'A collection row is asked for in its sort order, and a stored Playlist Order is left as stored');
assert.match(loadItemsSource.match(/function loadCollections\([^]*?end function/)[0], /SortOrder: rowSortOrderParam\(getStringSetting\(settings, "ui\.home\.collectionsRowSortOrder", "ascending"\)\)/, 'The Collections row is asked for in its sort order');
const audioRow = loadItemsSource.match(/function loadAudio\(\)[^]*?end function/)[0];
assert.match(audioRow, /SortBy: rowSortByParam\(getStringSetting\(settings, "ui\.home\.audioRowsSortBy", "name"\)\)/, 'The Audio row is asked for in its sort');
assert.match(audioRow, /DateCreated,PremiereDate,SortName",/, 'The Audio row asks for what a list joined from several libraries is sorted on');
assert.match(loadItemsSource.match(/function loadCollections\([^]*?end function/)[0], /DateCreated,PremiereDate,SortName",/, 'So does the Collections row');
assert.match(audioRow, /SortOrder: rowSortOrderParam\(getStringSetting\(settings, "ui\.home\.audioRowsSortOrder", "ascending"\)\)/, 'The Audio row is asked for in its sort order');
process.stdout.write('PASS: Collections and Audio row sort settings wiring (17 checks)\n');

// Chart rows match their titles against the library, by provider id on Emby and through a paged
// index of the library's ids on Jellyfin, and a TMDB chart types its titles from its path
assert.match(loadItemsSource.match(/function matchOnEmby\([^]*?end function/)[0], /IncludeItemTypes: "Movie,Series",\s+CollapseBoxSetItems: false,\s+AnyProviderIdEquals:/, 'Emby filters by provider id on the server');
assert.match(loadItemsSource.match(/function readLibraryIndex\([^]*?end function/)[0], /StartIndex: start,\s+Limit: LIBRARY_INDEX_PAGE[^]*?pageFull = data\.Items\.Count\(\) = LIBRARY_INDEX_PAGE/, 'Jellyfin reads the library a page at a time until a page comes back short');
assert.match(loadItemsSource.match(/function customRowCard\([^]*?end function/)[0], /for each key in providerKeys\(item\)\s+if owned\.DoesExist\(key\)/, 'An owned chart title becomes its library card');
assert.match(loadItemsSource, /if source = "tmdb_chart" then rowType = externalList\.ChartItemType\(chartType\)/, 'A TMDB chart types its titles from the path');
assert.match(loadItemsSource.match(/function loadCustomDynamicList\([^]*?end function/)[0], /APIRequest\("\/Moonfin\/CustomRows\/Items", externalList\.Localized\(/, 'A custom row asks for the device language');
assert.match(await readFile('components/home/MediaBarTask.bs', 'utf8'), /APIRequest\("\/Moonfin\/CustomRows\/Items", externalList\.Localized\(query\)\)/, 'An outside list on the media bar asks for it too');
process.stdout.write('PASS: external rows wiring (6 checks)\n');

// Library lists keep each server's order and leave out what an Emby user hid from My Media
assert.match(await readFile('components/tasks/MultiServerTask.bs', 'utf8'), /itemsArray = withoutHiddenViews\(itemsArray, embyHiddenViews\(userSession\)\)/, 'Multi-server views drop the libraries an Emby user hid');
for (const nav of ['components/Sidebar.bs', 'components/JFOverhang.bs']) {
    const navSource = await readFile(nav, 'utf8');
    assert.match(navSource, /for each lib in librariesByServer\(allLibs\)/, `${nav} keeps each server's library order`);
    assert.doesNotMatch(navSource, /sortLibrariesAlphabetically/, `${nav} no longer sorts libraries A to Z`);
}
assert.match(await readFile('components/Sidebar.bs', 'utf8'), /if isEmbyServer\(\) then views = withoutHiddenViews\(views, chainLookupReturn\(sessionNow\(\), "user\.configuration\.MyMediaExcludes", \[\]\)\)/, 'The nav list drops the libraries an Emby user hid');
process.stdout.write('PASS: library order wiring (6 checks)\n');

// A list joined from several servers is sorted again, with each server asked for the values it sorts on
const multiServerTaskSource = await readFile('components/tasks/MultiServerTask.bs', 'utf8');
assert.match(multiServerTaskSource, /sortsJoinedList = sessions\.count\(\) > 1 and LCase\(endpoint\) = "\/items"/, 'Only a list joined from several servers on the route that sorts by SortBy is sorted again');
assert.match(multiServerTaskSource, /params = withProviderIds\(params\)\s+if sortsJoinedList then params = withSortFields\(params\)/, 'A list that is sorted again asks for the values it is sorted by');
assert.match(multiServerTaskSource, /if sortsJoinedList then results = libraryScope\.Sorted\(results, params\)/, 'A list joined from several servers is sorted again');
process.stdout.write('PASS: multi-server sort wiring (3 checks)\n');

// Deleting or moving a playlist row names its entry id, which Emby keeps apart from the item's id
assert.match(await readFile('source/api/Items.bs', 'utf8'), /tmp\.playlistItemId = \(item\.LookupCI\("PlaylistItemId"\) \?\? ""\)\.ToStr\(\)/, 'Each playlist row keeps its entry id');
const itemMenuTask = await readFile('components/itemMenu/ItemMenuTask.bs', 'utf8');
assert.match(itemMenuTask, /taskRequest\(`Playlists\/\$\{request\.playlistId\}\/Items`, \{ EntryIds: request\.entryId \}\), "DELETE"\)/, 'The row menu deletes by entry id');
assert.match(itemMenuTask, /taskRequest\(`Playlists\/\$\{request\.playlistId\}\/Items\/\$\{request\.entryId\}\/Move\/\$\{request\.newIndex\.toStr\(\)\}`, \{\}\), "POST"\)/, 'The move names the entry id and where it goes');
const itemMenuHostSource = await readFile('components/itemMenu/itemMenuHost.bs', 'utf8');
assert.match(itemMenuHostSource.match(/sub itemMenuChangePlaylist\([^]*?end sub/)[0], /rows\.removeChildIndex\(from\)[^]*?m\.top\.callFunc\("playlistRowsChanged", target\)[^]*?runItemMenuTask/, 'The row goes before the server answers');
assert.match(itemMenuHostSource.match(/sub onItemMenuPlaylistChanged\([^]*?end sub/)[0], /rows\.insertChild\(row, request\.from\)/, 'And comes back if the server refuses');
assert.match(itemMenuHostSource.match(/sub runItemMenuEntry\([^]*?end sub/)[0], /if fromStart and type\(subject\.card\.json\) = "roAssociativeArray" then subject\.card\.json = itemMenuFromStart\(subject\.card\.json\)\s+m\.top\.playlistItemSelected = playlistRowIndex\(subject\.card\)/, 'Restart on a playlist row takes its resume point away before the playlist plays from it');
assert.deepEqual([...itemMenuHostSource.match(/sub itemMenuHide\([^]*?end sub/)[0].matchAll(/itemMenuPushSettings\((.*)\)/g)].map((match) => match[1]), ['{ "hiddenNextUpSeries": nextUpMap, "hiddenContinueWatchingItems": watchingMap }', '{ "hiddenContinueWatchingItems": watchingMap }'], 'Hiding quotes the setting names, since a bare key reaches the server lowercased on the device');
assert.match(mainActions, /APIRequest\(`\/Playlists\/\$\{playlistID\}\/Items`, \{ EntryIds: entryID \}\)[^]*?requestResponse\(req, "DELETE"\)/, 'The delete names the entry id');
assert.match(mainActions.match(/sub removeItemFromMyList\([^]*?end sub/)[0], /MainAction\.removeItemFromPlaylist\(playlistID, MainAction\.playlistEntryId\(playlistID, itemID\)\)/, 'My List takes a title out by its entry id too');
const playlistViewHost = await readFile('components/music/playlistViewHost.bs', 'utf8');
assert.match(playlistViewHost.match(/function playlistViewRows\([^]*?end function/)[0], /m\.top\.activeTracks = shownRows\s+return shownRows/, 'A playlist screen shows the rows playback reads');
assert.match(await readFile('components/music/PlaylistDetails.bs', 'utf8'), /m\.itemList\.content = playlistViewRows\(rows\)/, 'The classic playlist screen lists them');
assert.match(await readFile('components/details/ModernItemDetails.bs', 'utf8'), /m\.trackGrid\.content = playlistViewRows\(m\.musicList\)/, 'So does the modern one');
assert.match(await readFile('components/details/SpotlightItemDetails.bs', 'utf8'), /shown = playlistViewRows\(rows\)\.getChildren\(-1, 0\)/, 'And Spotlight');
for (const screen of ['components/music/PlaylistDetails.xml', 'components/details/ModernItemDetails.xml', 'components/details/SpotlightItemDetails.xml']) {
    const xml = await readFile(screen, 'utf8');
    assert.match(xml, /<function name="playlistRowsChanged" \/>/, `${screen} redraws its rows after the menu changes them`);
    assert.match(xml, /<field id="activeTracks" type="node" \/>/, `${screen} hands playback the rows it shows`);
}
process.stdout.write('PASS: playlist row wiring (17 checks)\n');

// A playlist's sort and filters reach what plays, the menu and the request that feeds them
const mainEventHandlers = await readFile('source/MainEventHandlers.bs', 'utf8');
for (const handler of ['onPlaylistItemSelectedEvent', 'onPlaylistPlayAllEvent', 'onPlaylistShuffleEvent']) {
    assert.match(mainEventHandlers.match(new RegExp(`sub ${handler}\\([^]*?end sub`))[0], /tracksNode = screenContent\.activeTracks \?\? screenContent\.listData/, `${handler} plays the rows that show`);
}
assert.match(await readFile('source/api/Items.bs', 'utf8'), /"Fields": "DateCreated,SortName"/, 'The playlist rows carry what Date Added and Name sort by');
assert.match(playlistViewHost.match(/function playlistViewRowOptions\([^]*?end function/)[0], /if not playlistViewInOrder\(\)\s+options\.playlist\.first = true\s+options\.playlist\.last = true/, 'A row only moves where the playlist order shows');
assert.match(playlistViewHost.match(/sub playlistViewRedraw\([^]*?end sub/)[0], /"moreActionsButton" then moreIndex = i\s+end for\s+if index < 0 then index = moreIndex/, 'A redraw goes back to More Actions when the button sits behind it');
assert.match(await readFile('components/itemMenu/itemMenuDetailHost.bs', 'utf8'), /playlistViewRowMarked\(action, card, menuJson\)/, 'A row the menu marks keeps the change for the filters');
for (const screen of ['components/details/ModernItemDetails.bs', 'components/details/SpotlightItemDetails.bs']) {
    assert.match(await readFile(screen, 'utf8'), /sub handleScreenButtonAction\(action as string\)\s+if playlistViewAction\(action\) then return/, `${screen} hands a playlist's buttons to the shared actions`);
}
process.stdout.write('PASS: playlist sort and filter wiring (9 checks)\n');

const deepLinkVideo = mainEventHandlers.match(/sub onDeepLinkingEvent\([^]*?end sub/)[0];
assert.match(deepLinkVideo, /if not isStringEqual\(args\.LookupCI\("resume"\), "false"\)[^]*?getJsonWithin\([^]*?json = \{ UserData: \{ PlaybackPositionTicks: episodeBrowser\.ResumeTicks\(\{ json: item \}\) \} \}[^]*?json: json/, 'A deep-linked video resumes from its saved place unless the link says resume=false');
process.stdout.write('PASS: deep link resume wiring (1 check)\n');

// Unlock notifications only run against a plugin that serves them, read in the background for as
// long as the account is signed in, and follow the switch on the achievements screen straight away
const achievementsApi = await readFile('source/api/Achievements.bs', 'utf8');
assert.match(achievementsApi.match(/function Probe\([^]*?end function/)[0], /features = GetMap\("admin\/ui-features"\)[^]*?unlockToastsEnabled: isValid\(features\) and/, 'Unlock notifications are only on when the plugin says it serves them');
const readUnlocks = achievementsApi.match(/function ReadUnlocks\([^]*?end function/)[0];
assert.match(readUnlocks, /if not toastSettings\.enabled\s+' [^\n]*\s+state\.cursor = ""\s+return invalid/, 'Switched off, nothing is read and the cursor starts again');
assert.match(readUnlocks, /if now <> "" then state\.cursor = now\s+if cursor = "" then return invalid/, 'The first read only records the server clock');
assert.match(achievementsApi.match(/function SaveUnlockToasts\([^]*?end function/)[0], /preferences = GetMap\([^]*?preferences\.AddReplace\("EnableUnlockToasts", enabled\)\s+written = Post\(`users\/\$\{userId\}\/preferences`, 400, preferences\)/, 'The switch writes over a fresh copy of the preferences');
const mainSource = await readFile('source/Main.bs', 'utf8');
assert.match(mainSource, /app_start:\s+stopAchievementsPoll\(\)/, 'The reads stop on the way out of an account');
assert.match(mainSource, /startServerMessages\(\)\s+startAchievementsPoll\(\)/, 'And start once the next one is in');
assert.match(mainSource.match(/sub onAchievementUnlocks\([^]*?end sub/)[0], /if unlocks\.muteDuringPlayback and isVideoPlaying\(\) then return/, 'Unlocks are held back during playback when the user asked');
const pollTask = await readFile('components/achievements/AchievementsPollTask.bs', 'utf8');
assert.match(pollTask, /m\.global\.observeFieldScoped\("unlockToastSettings", port\)[^]*?achievements\.AdoptUnlockSettings\(unlockState, msg\.getData\(\)\)/, 'The reads take the settings the switch saved');
assert.match(await readFile('components/achievements/AchievementsScreen.bs', 'utf8'), /m\.global\.unlockToastSettings = result\.settings/, 'The switch hands its saved settings over');
assert.match(await readFile('components/BaseScene.xml', 'utf8'), /<NotificationBanner id="notificationBanner" \/>/, 'The banner sits on the scene');
await access('images/achievements/notifications_active.webp');
process.stdout.write('PASS: achievement unlock wiring (11 checks)\n');

// Friends and chat ride the same reads as the unlocks, every 30 seconds or every 10 with a chat
// open, and only where the plugin has them switched on
assert.match(achievementsApi.match(/function Probe\([^]*?end function/)[0], /friendsEnabled: achievementsModel\.Field\(config, "FriendsEnabled"\) <> false/, 'The probe reads whether friends are on');
assert.match(achievementsApi.match(/function Post\([^]*?end function/)[0], /method = "POST" as string\) as object[^]*?req\.SetRequest\(method\)/, 'Writes can delete and patch as well as post');
assert.match(achievementsApi.match(/function Social\([^]*?end function/)[0], /written = Post\(`users\/\$\{userId\}\/\$\{path\}`, 429, sent, method\)/, 'The rate limit reads as a refusal with its own wording');
assert.match(achievementsApi.match(/function FetchServerUsers\([^]*?end function/)[0], /directory = Request\(`users\/\$\{userId\}\/directory`\)[^]*?ParseSocialUsers\(getJson\(APIRequest\("\/Users"\)\)\)/, 'People come from the plugin directory, falling back to /Users');
assert.match(achievementsApi.match(/function FetchAttachment\([^]*?end function/)[0], /req\.GetToFile\(path\) <> 200/, 'A photo is saved to a file with the token on the request');
assert.match(achievementsApi.match(/function SaveSocialPrivacy\([^]*?end function/)[0], /preferences = GetMap\([^]*?ApplySocialPrivacy\(preferences, privacy\)/, 'Privacy writes over a fresh copy of the preferences');
assert.match(pollTask, /if socialOn then readSocial\(\)/, 'The friends and chats are read with the unlocks');
assert.match(pollTask.match(/sub readSocial\([^]*?end sub/)[0], /m\.global\.social = \{[^}]*\}\s+if incoming\.count\(\) > 0 then m\.top\.incoming = incoming/, 'What the read found is shared and new messages are passed on');
assert.match(mainSource.match(/sub onChatMessages\([^]*?end sub/)[0], /get_user_setting_bool\("friends\.muteChatBanners", true\) and isVideoPlaying\(\) then return/, 'Chat banners are held back during playback unless the user turned that off');
const friendsXml = await readFile('components/friends/FriendsScreen.xml', 'utf8');
assert.match(friendsXml, /<Timer id="chatTimer" duration="10" repeat="true" \/>/, 'An open chat asks for new messages every 10 seconds');
const friendsScreen = await readFile('components/friends/FriendsScreen.bs', 'utf8');
assert.match(friendsScreen.match(/sub leaveView\([^]*?end sub/)[0], /m\.chatTimer\.control = "stop"\s+requestSocial\(\{ kind: "openConversation", conversationId: "" \}\)/, 'Leaving a chat stops its reads and lets its banners through again');
for (const nav of ['components/JFOverhang.bs', 'components/Sidebar.bs']) {
    const navSource = await readFile(nav, 'utf8');
    assert.match(navSource, /if not kids and m\.friendsButtonEnabled and socialAvailable\(\) then m\.navItems\.push\(m\.friendsItem\)/, `${nav} shows the Friends button only where it can open`);
    assert.match(navSource, /else if item\.id = "friends"\s+m\.global\.sceneManager\.callFunc\("friends"\)/, `${nav} opens friends from the button`);
}
const settingsSource = await readFile('components/settings/settings.bs', 'utf8');
assert.match(settingsSource, /if requirement = "social" then return achievements\.SocialAvailable\(\)/, 'The friends settings only show where friends are on');
assert.match(await readFile('settings/settings.json', 'utf8'), /"settingName": "navbar\.show_friends",[^}]*"requires": "social"/, 'The Friends button setting follows them');
await access('images/icons/friends.webp');
const glyphTable = await readFile('source/utils/settingsGlyphs.bs', 'utf8');
const glyphNames = [...glyphTable.matchAll(/^\s+"([a-z0-9_]+)":\s+&h[0-9A-F]+/gm)].map(match => match[1]);
assert.ok(glyphNames.includes((await readFile('settings/settings.json', 'utf8')).match(/"settingName": "navbar\.show_friends",\s+"glyph": "([a-z0-9_]+)"/)[1]), 'The Friends button setting draws its glyph');
process.stdout.write('PASS: friends and chat wiring (19 checks)\n');
assert.match(settingsSource, /if requirement = "liveTv" then return libraryOrder\.HasLiveTv\(libraryOrder\.Loaded\(\)\)/, 'The Live TV button setting goes by the libraries the bar loaded');
assert.match(await readFile('settings/settings.json', 'utf8'), /"settingName": "navbar\.show_livetv",[^}]*"requires": "liveTv"/, 'and only shows where one of them is Live TV');
process.stdout.write('PASS: Live TV button setting (2 checks)\n');

// The seasonal effects sync under Core's names, run only while home is on screen, and draw
// from images that all ship with the app
assert.match(settingsSyncSource, /\{ pluginKey: "seasonalSurprise", rokuKey: "seasonal\.surprise", type: "seasonalEffect" \}/, 'The seasonal effect syncs under Core\'s name');
assert.match(settingsSyncSource, /\{ pluginKey: "seasonalDensity", rokuKey: "seasonal\.density", type: "seasonalDensity" \}/, 'The density syncs under Core\'s name');
const homeSource = await readFile('components/home/Home.bs', 'utf8');
assert.match(homeSource.match(/sub OnScreenShown\([^]*?end sub/)[0], /m\.seasonalEffects\.callFunc\("play"\)/, 'The effect runs while home is shown');
assert.match(homeSource.match(/sub OnScreenHidden\([^]*?end sub/)[0], /m\.seasonalEffects\.callFunc\("halt"\)/, 'The effect holds still while home is covered');
assert.match(await readFile('components/home/Home.xml', 'utf8'), /<SeasonalEffects id="seasonalEffects" \/>\s*<\/children>/, 'The effect draws over everything on the home screen');
const settingsTree = JSON.parse(await readFile('settings/settings.json', 'utf8'));
const findSetting = (nodes, name) => {
    for (const node of nodes) {
        if (node.settingName === name) return node;
        const found = node.children && findSetting(node.children, name);
        if (found) return found;
    }
    return null;
};
const effectsSource = await readFile('source/utils/seasonalEffects.bs', 'utf8');
const listed = (name) => [...effectsSource.match(new RegExp(`function ${name}\\(\\) as object\\s+return \\[([^\\]]*)\\]`))[1].matchAll(/"([^"]+)"/g)].map(match => match[1]);
assert.deepEqual(findSetting(settingsTree, 'seasonal.surprise').options.map(option => option.id).sort(), listed('Effects').sort(), 'The setting offers every effect');
assert.deepEqual(findSetting(settingsTree, 'seasonal.density').options.map(option => option.id), listed('Densities'), 'The setting offers every density');
const palette = (name) => [...effectsSource.match(new RegExp(`${name}: \\[("#[^\\]]*)\\]`))[1].matchAll(/"#([0-9a-f]{6})"/g)].map(match => match[1]);
const followerSource = await readFile('components/seasonal/SeasonalFollower.bs', 'utf8');
const followerArt = [...new Set([...followerSource.matchAll(/"(follower-[A-Za-z-]+)"/g)].map(match => match[1]))];
const artwork = ['dot', 'flake', 'leaf', 'leaf-mirror', 'disc', 'glow', 'spark', 'rocket', 'star', 'bat', 'blossom', 'candy', 'bee', 'ghost', 'heart', 'egg', 'lantern',
    ...followerArt, ...palette('petals').map(color => `petal-${color}`), ...palette('baubles').map(color => `bauble-${color}`)];
assert.deepEqual((await readdir('images/seasonal')).sort(), artwork.map(name => `${name}.webp`).sort(), 'Every seasonal image the effects and followers name ships, and nothing else');
const followerStyles = followerSource.match(/function followerStyles\(\) as object\s+return \{([^]*?)\n    \}/)[1];
const effectFollowers = effectsSource.match(/function FollowerStyles\(effect as string\) as object\s+styles = \{([^]*?)\n        \}/)[1];
for (const [, style] of effectFollowers.matchAll(/"(\w+)"/g)) {
    assert.match(followerStyles, new RegExp(`^\\s+${style}: \\{`, 'm'), `The ${style} follower is drawn`);
}
assert.ok(glyphNames.includes(findSetting(settingsTree, 'seasonal.surprise').glyph), 'The seasonal effect draws its glyph');
assert.ok(glyphNames.includes(findSetting(settingsTree, 'seasonal.density').glyph), 'The density draws its glyph');
process.stdout.write('PASS: seasonal effects wiring (12 checks)\n');

// The effect previews over Home while its own rows have focus and goes with them, the follower lands on
// Home's focused card while its switch has focus, and only one effect runs at a time since Home's stops
// under Settings
for (const key of ['seasonal.surprise', 'seasonal.density', 'seasonal.follower']) assert.ok(previewTable.includes(`"${key}": "home"`), `${key} shows on the Home preview`);
const effectPreview = await readFile('components/settings/SettingsLivePreview.bs', 'utf8');
assert.match(effectPreview, /inArray\(\["seasonal\.surprise", "seasonal\.density"\], state\.focusedSetting\)/, 'The effect only runs while one of its rows has focus');
assert.match(effectPreview, /m\.effect\.callFunc\("halt"\)\s+m\.effect = invalid\s+end if\s+m\.holder\.removeChildrenIndex/, 'The preview stops its effect before it takes it away');
const effectRunner = await readFile('components/seasonal/SeasonalEffects.bs', 'utf8');
assert.match(effectRunner.match(/sub preview\([^]*?end sub/)[0], /unobserveFieldScoped\("overlaySettingsChanged"\)[^]*?runEffect\(effect, density, tried\.follow = true and isValid\(tried\.target\)\)/, 'The preview effect stops listening for saves and builds followers only where it\'s told they land');
assert.match(homeSource.match(/sub onSettingsOpen\([^]*?end sub/)[0], /settingsOpen = true\s+m\.seasonalEffects\.callFunc\("halt"\)[^]*?isSameNode\(m\.top\)\s+m\.seasonalEffects\.callFunc\("play"\)/, "Home's effect stops under Settings and comes back once it closes over Home");
assert.match(homeSource.match(/sub onSettingsOpen\([^]*?end sub/)[0], /isSameNode\(m\.top\)[^]*?m\.homeRows\.focusBitmapBlendColor = coreFocusColor\(\)\s+end if/, 'Settings closing over Home gives the cursor the focus color back after a theme recolored it');
// The stage's frame shows only along its edges, so it's clipped to bands there rather than redrawn over the whole stage on every frame of an effect
assert.doesNotMatch(await readFile('components/settings/SettingsLivePreview.xml', 'utf8'), /stage24/, 'No stage frame image spans the whole stage');
assert.doesNotMatch(await readFile('components/home/homeRowStack.bs', 'utf8'), /clippingRect = .*\[0, 0, 0, 0\]/, 'An empty clip would hide Home\'s backdrop');
assert.match(effectPreview, /clip\.clippingRect = band[^]*?stage24cover[^]*?stage24s2/, 'The stage corners and line are drawn in clipped bands');
// The preview's particles hold still while the remote is in use, through the same hold home uses on a low end device
assert.match(effectRunner.match(/sub preview\([^]*?end sub/)[0], /m\.holdsOnAnyTier = true/, 'The preview effect holds on any device');
assert.match(effectRunner.match(/sub hold\([^]*?end sub/)[0], /m\.tier <> "low" and not m\.holdsOnAnyTier/, 'Through the one hold home uses');
assert.match(effectPreview.match(/sub redraw\([^]*?end sub/)[0], /m\.effect\.callFunc\("hold"\)/, 'Every change on the remote holds the preview effect');
process.stdout.write('PASS: seasonal effect preview (12 checks)\n');

// Sync follows the profile picked on this device, which stays local, and the panel that picks it
// loads, saves and resets on a task
const syncSource = await readFile('source/utils/settingsSync.bs', 'utf8');
const syncFunction = (name) => syncSource.match(new RegExp(`^    (?:function|sub) ${name}\\([^]*?^    end (?:function|sub)`, 'm'))[0];
assert.match(syncFunction('PullFromServer'), /FetchResolvedProfile\(settingsSync\.ActiveProfile\(\)\)/, 'A pull reads the profile in use');
assert.doesNotMatch(syncSource, /Settings\/(?:Profile|Resolved)\/tv/, 'No route names the TV profile outright');
assert.match(syncFunction('ProfileBody'), /FormatJson\(\{ "profile": profileData, "clientId": "roku" \}\)/, 'The push body keeps its keys\' case on the device');
const siloRatingWrites = (await readFile('source/api/silo/SiloActions.bs', 'utf8')).match(/silo\.Write\(r, "PUT", ratingPath, [^)]*\)/g);
assert.deepEqual(siloRatingWrites, Array(2).fill('silo.Write(r, "PUT", ratingPath, { "rating": score })'), 'Both Silo rating writes keep their key\'s case on the device');
assert.doesNotMatch(syncFunction('GetMappings'), /plugin\.syncProfile/, 'The picked profile never syncs');
assert.doesNotMatch(syncSource, /pluginKey: "seerrBlockNsfw"/, 'The NSFW value older apps stored without anyone picking it is never read');
assert.match(syncFunction('PullFromServer'), /SetSeerrBlockNsfw\(settingsSync\.ToBooleanValue\(profile\.seerrHideNsfw, true\)\)/, 'A pulled NSFW choice reaches the filter itself');
assert.match(syncFunction('FullProfile'), /profileData\["seerrHideNsfw"\] = seerrBlocksNsfw\(\)/, 'and a save sends what the filter does');
assert.match(syncFunction('RestoreLocalDefaults'), /SetSeerrBlockNsfw\(true\)/, 'A reset turns the filter back on');
assert.match(syncSource, /pluginKey: "tmdbApiKey"[^}]*receiveOnly: true/, 'The TMDB key is never saved back or reset');
assert.match(syncFunction('FullProfile'), /profileData\["seerrRows"\][^]*profileData\["homeSections"\][^]*profileData\["homeRowOrder"\]/, 'A save carries the Seerr rows and the whole home layout');
const syncTask = await readFile('components/settings/SettingsSyncTask.bs', 'utf8');
for (const name of ['loadProfile', 'saveProfile', 'resetProfile']) assert.match(syncTask, new RegExp(`^sub ${name}\\(\\)`, 'm'), `The task can ${name}`);
assert.match(syncTask.match(/sub resetProfile\([^]*?end sub/)[0], /DeleteProfile[^]*RestoreLocalDefaults\(\)\s+settingsSync\.PullFromServer\(\)/, 'A reset clears the server, then this device, then reads the profile again');
assert.match(settingsSource, /selectedItem\.settingName = "plugin\.syncProfiles"\s+showSettingsSyncPanel\(\)/, 'The sync entry opens the panel');
assert.match(settingsSource, /takeSettings\(configTree, \["plugin\.enabled", "plugin\.syncProfiles"\]\)\s+'[^\n]*\s+takeSettingByName\(configTree, "plugin\.settingsSync"\)/, 'Settings Sync lists the plugin switch and the panel, and the sync switch stays out of the list');
const syncEntry = findSetting(settingsTree, 'plugin.syncProfiles');
assert.equal(syncEntry.type, '', 'The sync entry opens a panel rather than holding a value');
assert.equal(findSetting(settingsTree, 'plugin.settingsSync').default, 'true', 'The sync switch keeps its default');
for (const glyph of ['extension', 'public', 'desktop_windows', 'phone_iphone', 'tv', 'cloud_download', 'cloud_upload', 'restart_alt']) {
    assert.ok(glyphNames.includes(glyph), `The sync panel draws ${glyph}`);
}
assert.match(syncFunction('GetMappings'), /\{ pluginKey: "libraryStyle", rokuKey: "ui\.library\.style", type: "direct" \}/, 'The library style syncs under Core\'s name');
assert.match(syncFunction('GetMappings'), /\{ pluginKey: "musicLibraryStyle", rokuKey: "ui\.library\.musicStyle", type: "direct" \}/, 'The music library style syncs under the profile\'s name');
const musicStyle = findSetting(settingsTree, 'ui.library.musicStyle');
assert.equal(musicStyle.default, 'immersive', 'Immersive is the music library default');
assert.deepEqual(musicStyle.options.map(option => option.id), ['classic', 'quickAccess', 'immersive'], 'The music styles keep the values the profile stores');
assert.match(syncFunction('GetMappings'), /\{ pluginKey: "keyboardStyle", rokuKey: "ui\.keyboard\.style", type: "keyboardStyle" \}/, 'The keyboard style syncs under the profile\'s name');
const keyboardStyle = findSetting(settingsTree, 'ui.keyboard.style');
assert.equal(keyboardStyle.default, 'docked', 'Docked is the keyboard default');
const keyboardSource = await readFile('components/keyboards/TVKeyboard.bs', 'utf8');
assert.match(keyboardSource, /settingOr\(tvKeyboard\.STYLE_SETTING, "docked"\)/, 'Signed in, the keyboard falls back to the default the setting shows');
assert.match(keyboardSource, /get_setting\(tvKeyboard\.DEVICE_STYLE_SETTING, "docked"\)/, 'Signed out, the keyboard reads the device style with the same default');
assert.match(keyboardSource, /isValidAndNotEmpty\(m\.global\.session\.user\.authToken\)/, 'The keyboard waits for a token, since sign in sets the account id before the password');
assert.match(keyboardSource, /if entry = "IME"\s+openStylePicker\(\)/, 'The keyboard key opens the style picker');
assert.match(keyboardSource, /if m\.pickingStyle\s+pickStyle\(value\)/, 'Picking a style saves it and switches the keyboard');
assert.deepEqual(keyboardStyle.options.map(option => option.id), ['native', 'classic', 'glass', 'docked'], 'The keyboard styles keep the values the profile stores');
assert.match(settingsSource, /input = takeSettings\(configTree, \["ui\.keyboard\.style"\]\)[^]*generalChildren\.push\(settingsSection\("Input"\)\)\s+generalChildren\.Append\(input\)/, 'Keyboard Style sits under General > Input');
assert.match(syncFunction('GetMappings'), /\{ pluginKey: "dateFormat", rokuKey: "ui\.dateFormat", type: "dateFormat" \}/, 'The date format syncs under the profile\'s name');
const dateFormat = findSetting(settingsTree, 'ui.dateFormat');
assert.equal(dateFormat.default, 'system', 'Locale Default is the date format default');
assert.deepEqual(dateFormat.options.map(option => option.id), ['system', 'monthDay', 'dayMonth'], 'The date formats keep the values the profile stores');
assert.match(settingsSource, /clock = takeSettings\(configTree, \["ui\.showClock", "playback\.use24hourclock", "ui\.dateFormat"\]\)/, 'Date Format sits with the clock settings');
const styleStrings = await readFile('locale/en_US/translations.ts', 'utf8');
for (const name of ['Video Library Style', 'Docked', 'Show', 'Display', 'Music Library Style', 'Quick Access', 'Immersive', 'Keyboard Style', 'Native', 'Classic', 'Glass', 'Input']) assert.match(styleStrings, new RegExp(`<source>${name}</source>`), `${name} is translated`);
for (const name of ['Date Format', 'Locale Default', 'Month / Day (Nov 10)', 'Day / Month (10 Nov)']) assert.ok(styleStrings.includes(`<source>${name}</source>`), `${name} is translated`);
process.stdout.write('PASS: settings sync profiles (53 checks)\n');

// Every glyph a setting names is in the icon font, and the font and its table cover the same characters
const settingsJsonText = await readFile('settings/settings.json', 'utf8');
assert.doesNotMatch(settingsJsonText, /"icon": "[^"]*\.png"/, 'No setting still points at an icon image');
const namedGlyphs = new Set([...settingsJsonText.matchAll(/"glyph": "([a-z0-9_]+)"/g)].map(match => match[1]));
for (const glyph of namedGlyphs) assert.ok(glyphNames.includes(glyph), `The icon font has ${glyph}`);
const aboutGlyphs = [...settingsSource.matchAll(/aboutLink\(\{[^}]*glyph: "([a-z0-9_]+)"/g)].map(match => match[1]);
assert.ok(aboutGlyphs.length > 0, 'About lists its links');
for (const glyph of aboutGlyphs) assert.ok(glyphNames.includes(glyph), `The About link draws ${glyph}`);
const iconFont = await readFile('fonts/SettingsIcons.ttf');
const tableCount = iconFont.readUInt16BE(4);
let fontCodes = 0;
for (let i = 0; i < tableCount; i++) {
    const record = 12 + i * 16;
    if (iconFont.toString('latin1', record, record + 4) === 'OS/2') {
        const os2 = iconFont.readUInt32BE(record + 8);
        fontCodes = iconFont.readUInt16BE(os2 + 66) - iconFont.readUInt16BE(os2 + 64) + 1;
    }
}
assert.equal(fontCodes, glyphNames.length, 'The glyph table and the icon font cover the same characters');
const iconGlyphs = new Set([...(await readFile('source/utils/settingsIcons.bs', 'utf8')).matchAll(/(?::|\?\?)\s*"([a-z0-9_]+)"/g)].map(match => match[1]));
for (const glyph of iconGlyphs) assert.ok(glyphNames.includes(glyph), `The icon font has ${glyph}, fallbacks included`);
process.stdout.write(`PASS: settings glyphs (${namedGlyphs.size + aboutGlyphs.length + iconGlyphs.size + 3} checks)\n`);

// Show Libraries Individually syncs, shows only with the libraries button on, and puts the same
// library list in the nav with each button holding its own library
const listHolding = (nodes, name) => nodes.some(item => item.settingName === name) ? nodes : nodes.map(node => node.children && listHolding(node.children, name)).find(Boolean);
const navChildren = listHolding(settingsTree, 'navbar.show_libraries');
const librariesAt = navChildren.findIndex(item => item.settingName === 'navbar.show_libraries');
const individually = navChildren[librariesAt + 1];
assert.equal(individually.settingName, 'navbar.show_libraries_individually', 'The switch sits right after Show Libraries in Toolbar');
assert.deepEqual([individually.default, individually.glyph, individually.requires], ['false', navChildren[librariesAt].glyph, 'setting:navbar.show_libraries'], 'It starts off, shares the icon and only shows with the libraries button on');
assert.match(syncFunction('GetMappings'), /\{ pluginKey: "showLibrariesIndividually", rokuKey: "navbar\.show_libraries_individually", type: "bool" \}/, 'It syncs under the profile\'s name');
const navStrings = await readFile('locale/en_US/translations.ts', 'utf8');
for (const text of [individually.title, individually.description]) assert.ok(navStrings.includes(`<source>${text}</source>`), `${text} is translated`);
for (const nav of ['components/Sidebar.bs', 'components/JFOverhang.bs']) {
    const navSource = await readFile(nav, 'utf8');
    assert.match(navSource, /libraries = individually \? m\.libraryButtons : m\.libraryItems/, `${nav} draws the buttons from the libraries entry's own list`);
    assert.match(navSource, /else if isValid\(item\.lib\)\s+[^\n]*\n\s+m\.top\.librarySelected = libraryNodeFor\(item\.lib\)/, `${nav} opens the library the button holds`);
    assert.doesNotMatch(navSource, /getLibraryDataIndex/, `${nav} never finds a library by its id alone`);
}
process.stdout.write('PASS: libraries individually wiring (11 checks)\n');

// Sign in and the Settings connection test build the plugin record through one builder, so a
// test connection keeps every flag sign in reads, the thumbs one among them
const pluginApiSource = await readFile('source/api/MoonfinPlugin.bs', 'utf8');
assert.match(pluginApiSource.match(/function InfoFromPing\([^]*?end function/)[0], /tmdbThumbsSupported: result\.tmdbThumbsSupported \?\? false/, 'The plugin record keeps the thumbs flag');
const sessionSource = await readFile('source/utils/session.bs', 'utf8');
const signInPing = sessionSource.match(/sub CheckPluginStatus\(\)[^]*?end sub/)[0];
assert.match(signInPing, /pluginInfo = moonfinPlugin\.InfoFromPing\(result, displayName\)/, 'Sign in builds the plugin record with the shared builder');
// Sign in reaches Seerr through the plugin's Quick Connect bridge once the synced settings are in
assert.match(sessionSource, /if not settingsSync\.PullFromServer\(\) then settingsSync\.ShowBuiltInPick\(\)\s+session\.user\.SignInToSeerr\(\)/, 'Sign in draws a built in theme even with sync off, and tries Seerr after the settings sync');
assert.match(sessionSource.match(/sub SignInToSeerr\(\)[^]*?end sub/)[0], /status\.authenticated <> false then return[^]*?"authType": "quickconnect"/, 'Only an account without a Seerr session goes through Quick Connect');
const settingsPing = settingsSource.match(/sub onPluginPingComplete\(\)[^]*?end sub/)[0];
assert.match(settingsPing, /pluginInfo = moonfinPlugin\.InfoFromPing\(result, displayName\)/, 'The connection test builds the same plugin record');
assert.doesNotMatch(settingsPing, /tmdbAvailable:/, 'The connection test has no hand built copy of the record to fall behind');
assert.match(await readFile('components/tasks/PluginPingTask.bs', 'utf8'), /result\.addReplace\("seerrDisplayName", moonfinPlugin\.SeerrDisplayName\(\)\)/, 'The connection test keeps the Seerr name');

// Discover is Home's rows fed its own row list, so its rows, cards, backdrop and details are Home's
const discoverSource = await readFile('components/seerr/SeerrDiscoveryScreen.bs', 'utf8');
const discoverXml = await readFile('components/seerr/SeerrDiscoveryScreen.xml', 'utf8');
assert.match(discoverSource, /^import "pkg:\/components\/home\/homeRowStack\.bs"$/m, 'Discover runs Home\'s row code in its own scope');
assert.match(discoverSource.match(/sub init\(\)[^]*?end sub/)[0], /^\s+rowStackInit\(\)/m, 'and sets it up first');
for (const node of ['<HomeBackdrop id="homeBackdrop"', '<HomeRowDetails id="detailsSection"', '<HomeRows id="homeRows"', '<ModernFocusCard id="modernFocusCard"', '<Timer id="previewTimer"']) assert.ok(discoverXml.includes(node), `Discover hosts ${node.slice(1)}`);
assert.match(discoverSource.match(/sub onSlidersLoaded\([^]*?end sub/)[0], /rowIds = seerrHomeRows\.DiscoverRowIds\(\)[^]*?rowIds\.push\(seerrSliders\.RowId\(slider\.id, slider\.type\)\)[^]*?m\.homeRows\.rowIds = rowIds/, 'Discover\'s rows come before the admin\'s sliders');
assert.match(loadItemsSource, /info = record\.media\s+mediaType = record\.type/, 'A request card takes its media type from the request');
assert.match(loadItemsSource.match(/^function seerrShortcutRow\([^]*?^end function/m)[0], /for each item in seerrHomeRows\.Kept\(response\.results, false, seerrBlocksNsfw\(\)\)/, 'The shortcut tiles only borrow stills from titles the Trending row shows, so a blocked title\'s never fronts one');
const seerrListBranch = loadItemsSource.match(/^    if source = "seerr"[^]*?^    else$/m)[0];
assert.match(seerrListBranch, /endpoint = "\/api\/v1\/request"\s+queryParams = \{ take: "20", skip: skipText,/, 'Recent Requests reads the page it is asked for');
assert.match(seerrListBranch, /endpoint = "\/api\/v1\/media"\s+queryParams = \{ filter: "allavailable", sort: "mediaAdded", take: "20", skip: skipText \}/, 'and so does Recently Added');
assert.match(seerrListBranch, /endpoint = "\/api\/v1\/discover\/watchlist"\s+queryParams = \{ page: pageText \}/, 'and the watchlist');
assert.match(seerrListBranch, /queryParams\["requestedBy"\] = requestedBy\.ToStr\(\)/, 'Recent Requests sends requestedBy with its case, which a dotted key loses on the device');
assert.match(seerrListBranch, /m\.top\.totalPages = seerrPageCount\(response\)/, 'Every Seerr list row says how many pages it has, so Home reads on through them');
assert.match((await readFile('components/home/HomeRows.bs', 'utf8')).match(/^sub loadMoreSeerr\([^]*?^end sub/m)[0], /task\.additionalData = paging\.additionalData/, 'A plugin row\'s next page keeps the settings that make it a Seerr list');
assert.match(discoverSource.match(/sub OnScreenClosed\([^]*?end sub/)[0], /m\.slidersTask\.unobserveField\("response"\)[^]*?m\.badgeTask\.unobserveField\("response"\)[^]*?rowStackRelease\(\)/, 'Closing Discover drops a slider list or badge count still on its way before letting the rows go');
assert.match((await readFile('components/home/homeRowStack.bs', 'utf8')).match(/^sub rowStackRelease\([^]*?^end sub/m)[0], /releaseRows[^]*?clearHomeRatings\(\)[^]*?unobserveFieldScoped\("fire"\)[^]*?m\.outsideDetailsTask\.unobserveFieldScoped\("answer"\)/, 'and the row stack stops its ratings wait and lets go of the timers and lookups that watch the screen');
assert.match(discoverSource.match(/sub init\(\)[^]*?end sub/)[0], /m\.top\.optionsAvailable = false/, 'Options on Discover does nothing, as on Home\'s Seerr cards, rather than reach for an options panel the screen lacks');
assert.match(await readFile('components/home/Home.xml', 'utf8'), /<ModernFocusCard id="modernFocusCard" translation="\[111, 225\]"/, 'Home hosts the shared card where its own used to be');

// Settings are stored flat, so a dotted path that splits the key never finds Prefer Thumbnails
const homeRowsSource = await readFile('components/home/HomeRows.bs', 'utf8');
assert.doesNotMatch(miscSource, /"user\.settings\.ui\.home\.preferThumbnails"/, 'Prefer Thumbnails is read by its flat key');
assert.match(miscSource, /chainLookupReturn\(sessionNow\(\), "user\.settings\.`ui\.home\.preferThumbnails`", false\)/, 'Prefer Thumbnails has one reader');
// Every row's cards take Core's sizes and the art for the row's image type in one place
assert.doesNotMatch(homeRowsSource, /usePoster = not prefersThumbnails\(\)|imageWidth = row\.imageWidth/, 'No row picks its own card size or art');
assert.match(homeRowsSource.match(/sub layOutRow\([^]*?end sub/)[0], /imageType = homeCards\.RowImageType\(typeId, musicRow, m\.rowTypes\)/, 'A Classic row takes its image type');
assert.match(homeRowsSource.match(/sub layOutRow\([^]*?end sub/)[0], /row\.modernCards = drawn\.kind <> "classic" and not musicRow and useModernCardsForRow\(rowId\)/, 'Music rows keep square cards that never widen in Modern');
assert.match(homeRowsSource.match(/sub setRowItemSize\([^]*?end sub/)[0], /heights\.push\(ROW_TITLE_BAND \+ room \+ row\.cursorSize\[1\]\)[^]*?if FormatJson\(heights\) <> FormatJson\(m\.top\.rowHeights\) then m\.top\.rowHeights = heights/, 'and each row is as tall as its tallest card, written only when it changes');
assert.match(await readFile('components/home/HomeItem.bs', 'utf8'), /isStringEqual\(itemData\.type, ItemType\.EPISODE\) and not prefersThumbnails\(\) then wide\.Reverse\(\)/, 'Prefer Thumbnails picks an episode\'s own image over its series\' art');
assert.match((await readFile('components/home/HomeItem.bs', 'utf8')).match(/^function isBrowseTile\(\)[^]*?^end function/m)[0], /if itemType <> "seerrbrowse" then return false[^]*?return browseType = "studio" or browseType = "network"/, 'Only studio and network tiles sit as logos, and genre and shortcut tiles fill the card with their backdrop');
const homeData = await readFile('components/data/HomeData.bs', 'utf8');
assert.match(homeData, /sub setTitledThumb\([^]*?m\.top\.thumbnailURL = thumbUrl\s+m\.top\.widePosterURL = thumbUrl/, 'The titled thumb leads a card\'s wide art');
assert.doesNotMatch(homeData.match(/sub setTitledThumb\([^]*?end sub/)[0], /backdropURL/, 'The page behind a card keeps the plain backdrop');
process.stdout.write('PASS: tmdb thumbs wiring (32 checks)\n');

// The focused card's preview: the mode and the audio switch sit under Home Screen for modern rows
// and sync with the plugin, every way off the screen stops it, the controller never reports
// playback, and the corner piece keeps its transparency where the device reads it
const previewSettings = await readFile('settings/settings.json', 'utf8');
assert.match(previewSettings, /"title": "Media Preview",[^{}]*"settingName": "ui\.home\.mediaPreviewMode",\s+"glyph": "play_circle",\s+"requires": "setting:ui\.home\.rowsStyle!=v1",\s+"type": "radio",\s+"default": "media",\s+"options": \[\s+\{\s+"title": "Off",\s+"id": "off"\s+\},\s+\{\s+"title": "Media Preview",\s+"id": "media"\s+\},\s+\{\s+"title": "Trailer Preview",\s+"id": "trailer"\s+\}\s+\]/, 'Media Preview is a Home Screen choice of off, clip or trailer for modern rows');
assert.doesNotMatch(previewSettings, /"settingName": "ui\.home\.episodePreviewEnabled"/, 'The old switch has no row of its own, the choice writes it');
assert.match(previewSettings, /"settingName": "ui\.home\.previewAudioEnabled",\s+"glyph": "volume_up",\s+"requires": "setting:ui\.home\.rowsStyle!=v1&&setting:ui\.home\.episodePreviewEnabled",\s+"type": "bool",\s+"default": "true"/, 'Preview Audio follows Media Preview, on by default');
assert.match(settingsSyncSource, /\{ pluginKey: "episodePreviewEnabled", rokuKey: "ui\.home\.episodePreviewEnabled", type: "bool" \}/, 'The Media Preview switch syncs with the plugin');
assert.match(settingsSyncSource, /\{ pluginKey: "mediaPreviewMode", rokuKey: "ui\.home\.mediaPreviewMode", type: "direct" \}/, 'The Media Preview mode syncs with the plugin');
assert.match(settingsSyncSource, /\{ pluginKey: "previewAudioEnabled", rokuKey: "ui\.home\.previewAudioEnabled", type: "bool" \}/, 'Preview Audio syncs with the plugin');
const previewSettingsScreen = await readFile('components/settings/settings.bs', 'utf8');
assert.match(previewSettingsScreen, /homeLooks = takeSettings\(configTree, \[[^\]]*"ui\.home\.mediaPreviewMode", "ui\.home\.previewAudioEnabled"[^\]]*\]\)/, 'Both preview settings sit in the Home Screen Looks group');
const previewChoice = previewSettingsScreen.match(/sub applyRadioChoice\([^]*?^end sub/m)[0];
assert.match(previewSettingsScreen.match(/function storeRadioChoice\([^]*?^end function/m)[0], /if isStringEqual\(settingName, "ui\.home\.mediaPreviewMode"\) then dependsOn = "ui\.home\.episodePreviewEnabled"\s+if isStringEqual\(settingName, "ui\.home\.backdropStyle"\) then dependsOn = "ui\.home\.showBackdrop"\s+if dependsOn <> ""\s+switchOn = "true"\s+if isStringEqual\(selectedValue, "off"\) then switchOn = "false"\s+set_user_setting\(dependsOn, switchOn\)/, 'Picking a preview mode or a backdrop style writes its switch too');
assert.match(previewChoice, /dependsOn = storeRadioChoice\(selectedSetting\.settingName, selectedValue\)\s+if dependsOn <> "" then syncSettingToServer\(dependsOn, settingOr\(dependsOn, ""\)\)/, 'and syncs it');
assert.match(previewChoice, /refreshDependentRows\(selectedSetting\.settingName, dependsOn\)/, 'Preview Audio comes and goes with the switch the choice wrote');
assert.equal((previewSettingsScreen.match(/"ui\.home\.mediaPreviewMode"\) then (?:currentValue|selectedValue) = homePreview\.Mode\(m\.global\.session\.user\.settings\)/g) ?? []).length, 2, 'The row and the picker show the mode that plays');
const previewStrings = await readFile('locale/en_US/translations.ts', 'utf8');
for (const name of ['Media Preview', 'Preview Audio', 'Trailer Preview', 'Off']) assert.match(previewStrings, new RegExp(`<source>${name}</source>`), `${name} is translated`);
const previewDescription = previewSettings.match(/"description": "([^"]*)",\s+"settingName": "ui\.home\.mediaPreviewMode"/)[1];
assert.ok(previewStrings.includes(`<source>${previewDescription}</source>`), 'The Media Preview description is translated');
const previewHome = await readFile('components/home/Home.bs', 'utf8');
const previewStack = await readFile('components/home/homeRowStack.bs', 'utf8');
assert.match(previewHome, /^import "pkg:\/components\/home\/homeRowStack\.bs"$/m, 'Home runs the row code in its own scope');
assert.match(previewStack, /^import "pkg:\/components\/home\/modernPreview\.bs"$/m, 'and the row code brings the preview controller');
assert.match(previewHome.match(/sub OnScreenHidden\([^]*?end sub/)[0], /stopPreview\(\)/, 'A screen pushed over Home stops the preview');
assert.match(previewStack.match(/sub hideModernFocusCard\([^]*?end sub/)[0], /^\s*stopPreview\(\)/m, 'Taking the card down stops the preview first');
assert.match(previewStack.match(/sub onRowsFocusChanged\([^]*?end sub/)[0], /if not m\.homeRows\.isInFocusChain\(\)\s+stopPreview\(\)\s+stopHomeThemeMusic\(\)\s+return/, 'Focus leaving the rows stops the preview and the theme song');
assert.match(previewHome.match(/sub OnScreenHidden\([^]*?end sub/)[0], /stopPreview\(\)\s+stopHomeThemeMusic\(\)/, 'A screen pushed over Home stops the theme song after the preview, so a preview stopping there leaves nothing queued');
assert.match(previewStack.match(/sub onThemeMusicTimer\([^]*?end sub/)[0], /m\.previewPhase = "idle" and get_user_setting_bool\("playback\.thememusic\.homeRows", false\) and isThemeMusicEnabled\(\)/, 'A theme song on Home waits for its setting and for any preview');
assert.match(previewStack.match(/sub onItemDetailsLoaded\([^]*?end sub/)[0], /m\.previewDetails = json/, 'The details a card already fetched feed its preview');
const previewController = await readFile('components/home/modernPreview.bs', 'utf8');
assert.match(await readFile('components/home/Home.bs', 'utf8'), /observeFieldScoped\("settingsOpen", "onSettingsOpen"\)[^]*?sub onSettingsOpen\(\)\s+onPreviewSettingsOpen\(\)/, 'Home watches the settings overlay');
assert.match(previewController.match(/sub onPreviewSettingsOpen\([^]*?end sub/)[0], /settingsOpen = true[^]*?stopPreview\(\)/, 'Opening settings stops the preview');
assert.match(previewController.match(/sub onHomeRowsQuickPlay\([^]*?end sub/)[0], /stopPreview\(\)\s+stopHomeThemeMusic\(\)/, 'The Play key stops the preview and the theme song before the player comes');
assert.match(previewController.match(/sub playPreview\([^]*?end sub/)[0], /^\s+stopHomeThemeMusic\(\)\s+content = CreateObject/m, 'The theme song lets go of the media pipeline before a preview makes its Video');
assert.doesNotMatch(previewController, /playstateTask|Sessions\/Playing/, 'A preview never reports playback');
assert.match(previewController.match(/sub previewOnFocus\([^]*?end sub/)[0], /mode = homePreview\.Mode\(sessionNow\(\)\.user\.settings\)\s+if itemId = "" or itemId = m\.previewUnavailableId or mode = "off"/, 'A card asks the mode helper whether anything plays');
assert.doesNotMatch(previewController + previewHome + previewStack, /episodePreviewEnabled/, 'Nothing reads the old switch on its own');
assert.match(previewController.match(/sub onPreviewAnswer\([^]*?end sub/)[0], /else if isValidAndNotEmpty\(answer\.videoId\)\s+lookUpTrailer\(answer\.videoId\)/, 'An answer naming a YouTube trailer looks it up');
assert.match(previewController.match(/sub lookUpTrailer\([^]*?end sub/)[0], /m\.previewTask = CreateObject\("roSGNode", "TrailerPreviewTask"\)\s+m\.previewTask\.request = \{ requestId: m\.previewRequestId, videoId: videoId, index: 0, captions: false \}/, 'A YouTube trailer is resolved by the media bar\'s trailer task');
assert.match(previewController.match(/sub startPreviewFrom\([^]*?end sub/)[0], /start = 0\s+if m\.previewMode <> "trailer" then start = homePreview\.StartSeconds/, 'A trailer starts from the top');
assert.match(previewController.match(/sub onPreviewPosition\([^]*?end sub/)[0], /if m\.previewVideo\.position <= m\.previewMovedFrom then return\s+m\.previewPhase = "playing"\s+playCap = homePreview\.PlayCapSeconds\(m\.previewMode\)\s+if playCap > 0\s+startPreviewTimer\(playCap\)\s+else\s+m\.previewTimer\.control = "stop"\s+end if\s+m\.modernFocusCard\.callFunc\("revealPreview"\)/, 'The card only shows the video once its position moves, and only a clip has a cap');
assert.match(previewController.match(/sub previewOnFocus\([^]*?end sub/)[0], /if isValid\(homePreview\.OutsideTrailerQuery\(item\.json\)\)\s+mode = "trailer"\s+else if not homePreview\.IsLibraryItem\(item\.json\)/, 'An outside title plays its trailer in either mode');
assert.match(previewController.match(/sub onPreviewDwell\([^]*?end sub/)[0], /if isValid\(outsideQuery\)[^]*?m\.previewOutsideKey = homePreview\.DetailsKey\(outsideQuery\)\s+fetchOutsideDetails\(outsideQuery\)\s+return/, 'An outside title asks for its details and nothing else, through the fetch the details above the rows use');
const previewTaskSource = await readFile('components/home/HomePreviewTask.bs', 'utf8');
assert.match(previewTaskSource.match(/sub execute\([^]*?end sub/)[0], /else if m\.top\.action = "details"\s+loadOutsideDetails\(request, answer\)/, 'An outside title skips every server item lookup');
assert.match(previewTaskSource.match(/sub loadOutsideDetails\([^]*?end sub/)[0], /requestResponse\(APIRequest\("\/Moonfin\/Tmdb\/Details", request\.query\)/, 'The trailer and the details come from the plugin\'s TMDB details');
assert.match(previewStack.match(/sub fetchOutsideDetails\([^]*?end sub/)[0], /if not m\.outsideDetails\.DoesExist\(key\) and moonfinPlugin\.AreTmdbDetailsSupported\(\)\s+if m\.outsideDetailsKey = key then return/, 'A title is asked about once, only where the plugin offers TMDB details, and a preview waits on a lookup already under way');
assert.match(previewStack.match(/sub queueOutsideDetails\([^]*?end sub/)[0], /if not m\.homeRowInfoOverlay and not \(m\.focusedCarousel and isValid\(m\.focusedCarouselPanel\)\) then return[^]*?StartRatingsDebounce\(m\.outsideSettle, "onOutsideSettled"\)/, 'An outside title\'s details wait for focus to settle, and only where the details or a Carousel panel show');
assert.match(previewStack.match(/sub outsideDetailsReady\([^]*?end sub/)[0], /m\.focusedOutside\.key = key/, 'Details for a card focus has left are dropped');
assert.doesNotMatch(previewController.match(/sub onPreviewVideoState\([^]*?end sub/)[0], /revealPreview/, 'The playing state alone never reveals the video');
assert.match(await readFile('components/home/Home.xml', 'utf8'), /<Timer id="previewTimer"/, 'Home carries the preview timer');
const previewCard = await readFile('components/home/ModernFocusCard.xml', 'utf8');
assert.equal((previewCard.match(/pkg:\/images\/previewCorner\.webp/g) ?? []).length, 4, 'The card draws four corner pieces');
assert.doesNotMatch(previewCard, /scale="\[-/, 'The corners turn rather than mirror, since a negative scale never mirrors');
for (const name of ['mountPreview', 'revealPreview', 'unmountPreview']) assert.match(previewCard, new RegExp(`<function name="${name}"`), `The card offers ${name}`);
const previewCardSource = await readFile('components/home/ModernFocusCard.bs', 'utf8');
assert.match(previewCardSource.match(/^sub hideCard\(\)[^]*?^end sub/m)[0], /^\s*unmountPreview\(\)/m, 'Hiding the card takes the preview down first');
assert.match(previewCardSource.match(/^sub reflow\([^]*?^end sub/m)[0], /m\.reflowRow\.isSameNode\(row\)[^]*?resetRowReflow\(\)[^]*?m\.reflowRow = row/, 'The card moves aside the cards of the row it holds, wherever a late row has pushed it');
assert.match(homeRowsSource.match(/^sub flushPendingRows\(\)[^]*?^end sub/m)[0], /focusedRow = m\.top\.content\.getChild\(focused\[0\]\)[^]*?isSameNode\(focusedRow\)[^]*?m\.top\.jumpToRowItem = \[i, focused\[1\]\]/, 'A row that loads above the focused one leaves the viewer on their row');
assert.match(discoverSource.match(/sub OnScreenHidden\([^]*?end sub/)[0], /stopPreview\(\)/, 'Discover previews outside titles as Home does, and a screen pushed over it stops the preview');
const corner = await readFile('images/previewCorner.webp');
assert.ok(hasAlpha(corner, 'images/previewCorner.webp'), 'The corner piece keeps its transparency where the device reads it');
// A lossless WebP packs its width and height, less one, into 14 bits each after the signature
const cornerBits = corner.readUInt32LE(21);
assert.equal((cornerBits & 0x3fff) + 1, 8, 'The corner piece is 8 wide');
assert.equal(((cornerBits >>> 14) & 0x3fff) + 1, 8, 'The corner piece is 8 high');
assert.ok(corner.length < 1024, 'The corner piece is small');
process.stdout.write('PASS: home preview wiring (54 checks)\n');

// The Home Screen Backdrop is a choice of off, full screen, corner or top that writes the old
// switch too, and Home reads both through one helper
assert.match(previewSettings, /"title": "Home Screen Backdrop",\s+"settingName": "ui\.home\.backdropStyle",\s+"glyph": "image",\s+"type": "radio",\s+"default": "fullScreen",\s+"options": \[\s+\{\s+"title": "Off",\s+"id": "off"\s+\},\s+\{\s+"title": "Full Screen",\s+"id": "fullScreen"\s+\},\s+\{\s+"title": "Corner",\s+"id": "corner"\s+\},\s+\{\s+"title": "Top",\s+"id": "top"\s+\}\s+\]/, 'Home Screen Backdrop is a choice of off, full screen, corner or top');
assert.doesNotMatch(previewSettings, /"settingName": "ui\.home\.showBackdrop"/, 'The old backdrop switch has no row of its own, the choice writes it');
assert.match(settingsSyncSource, /\{ pluginKey: "homeBackdropEnabled", rokuKey: "ui\.home\.showBackdrop", type: "bool" \}/, 'The backdrop switch syncs with the plugin');
assert.match(settingsSyncSource, /\{ pluginKey: "homeBackdropStyle", rokuKey: "ui\.home\.backdropStyle", type: "direct" \}/, 'The backdrop style syncs with the plugin');
assert.equal((previewSettingsScreen.match(/"ui\.home\.backdropStyle"\) then (?:currentValue|selectedValue) = getHomeBackdropStyle\(m\.global\.session\.user\.settings\)/g) ?? []).length, 2, 'The row and the picker show the style Home draws');
assert.doesNotMatch(previewHome + previewStack, /"ui\.home\.showBackdrop"/, 'Home never reads the old backdrop switch on its own');
assert.match(previewStack, /maskUri = "pkg:\/images\/backdropCornerMask\.png"/, 'The corner backdrop fades out through its mask');
assert.match(previewStack, /maskUri = "pkg:\/images\/backdropTopMask\.webp"/, 'The top backdrop fades out through its mask');
for (const name of ['Full Screen', 'Corner', 'Top']) assert.match(previewStrings, new RegExp(`<source>${name}</source>`), `${name} is translated`);
// The settings preview draws the style behind its rows through Home's helper and masks, and draws a tried style with its switch
assert.ok(previewTable.includes('"ui.home.backdropStyle": "home"') && previewTable.includes('"ui.home.showBackdrop": "home"'), 'The backdrop style and its switch show on the Home preview');
assert.match(previewSettingsScreen, /if m\.tryKey = "ui\.home\.backdropStyle" then values\["ui\.home\.showBackdrop"\] = \(values\[m\.tryKey\] <> "off"\)\.ToStr\(\)/, 'A tried style is drawn with the switch it saves');
const rowsPreview = await readFile('components/setup/SetupHomeRowsPreview.bs', 'utf8');
assert.ok(rowsPreview.includes('"pkg:/images/backdropCornerMask.png"') && rowsPreview.includes('"pkg:/images/backdropTopMask.webp"'), 'The preview fades its backdrop through Home\'s masks');
assert.match(await readFile('components/setup/SetupDetailPreview.bs', 'utf8'), /sub drawBackdrop\(pal as object\)\s+if m\.live and not m\.pageLayout\.showBackdrop then return/, 'Every detail style drops its picture when the switch is off');
assert.match(await readFile('components/details/detailMetadataHost.bs', 'utf8'), /sub setBackdropImage\(itemData as object\)[^]*?backdropPoster\.visible = get_user_setting_bool\("ui\.itemdetail\.showBackdrop", true\)/, 'The detail screens that share the backdrop setter drop their picture when the switch is off');
process.stdout.write('PASS: home backdrop style wiring (16 checks)\n');

// Continue Watching and Next Up cards play on select through one check the press and the card menu share
assert.match(homeRowsSource.match(/function playsOnSelect\([^]*?end function/)[0], /if rowId <> "resume" and rowId <> "nextup" then return false\s+return isStringEqual\(get_user_setting\("ui\.home\.continueWatchingDefaultAction"\), "play"\)/, 'Only Continue Watching and Next Up rows play on select, and only when the setting says play');
assert.match(homeRowsSource.match(/sub itemSelected\(\)[^]*?end sub/)[0], /if isValid\(item\) and playsOnSelect\(m\.top\.rowItemSelected\[0\]\)/, 'A press checks the row it was made on');
assert.match(homeSource, /showItemMenu\(focusedItem, \{ playImmediately: m\.homeRows\.callFunc\("playsOnSelect", m\.homeRows\.rowItemFocused\[0\]\) \}\)/, 'The card menu asks the same check for the focused row');
assert.match(await readFile('components/home/HomeRows.xml', 'utf8'), /<function name="playsOnSelect" \/>/, 'Home can call the check');
process.stdout.write('PASS: play on select wiring (4 checks)\n');

// The server's answer to /Users/Me decides whether an access schedule has closed
const scheduleTask = await readFile('components/accessSchedule/AccessScheduleTask.bs', 'utf8');
assert.match(scheduleTask, /if not exempt and entries\.Count\(\) > 0 then refused = accessSchedule\.RefusedBy\(requestResponse\(APIRequest\("Users\/Me"\), "GET"\)\.status\)/, 'Only a user with a schedule who isnt an administrator asks the server');
const scheduleWatcher = await readFile('components/accessSchedule/AccessScheduleWatcher.bs', 'utf8');
assert.match(scheduleWatcher, /status = accessSchedule\.Status\(m\.entries, refused, day, secondOfDay\)/, 'The server answer decides whether the user is blocked');
assert.match(scheduleWatcher, /sub onRefused\(\)(?:\s+'[^\n]*)*\s+if m\.top\.userId = "" or m\.top\.blocked then return/, 'A refused request starts no look while blocked, and asks for another while one is under way');
assert.match(scheduleWatcher, /if result\.ok[^]*?else(?:\s+'[^\n]*)*\s+startTimer\(RETRY_SECONDS\)/, 'A failed read keeps the last answer and asks again');
assert.match(scheduleWatcher, /if m\.exempt then return\s+delay = POLL_SECONDS\s+if m\.entries\.Count\(\) = 0 then delay = IDLE_SECONDS/, 'An administrator isnt polled and a user without a schedule is polled every 15 minutes');
assert.match(scheduleWatcher, /else(?:\s+'[^\n]*)*\s+setBlocked\(true, invalid\)/, 'Without the plugin no time to come back is named');
assert.match(await readFile('components/data/SceneManager.bs', 'utf8'), /return group\.isSubType\("QuickLookItemDetails"\) or group\.isSubType\("TimesUp"\)/, 'Time\'s up draws over the screen it closed');
assert.doesNotMatch(showScenes.match(/function RunTimesUp\([^]*?end function/)[0], /clearScenes/, 'and leaves that screen up under it');
const pinGateRun = showScenes.match(/function RunPinGate\([^]*?end function/)[0];
assert.match(pinGateRun, /isNodeEvent\(msg, "switchUser"\)\s+return "switch"\s+else if isNodeEvent\(msg, "cancelled"\)\s+return "back"/, 'The PIN screen offers Switch User and Back leaves it');
assert.match(await readFile('source/Main.bs', 'utf8'), /if pinGate = "back" and isValid\(switchedFrom\) then SwitchToSavedUser\(switchedFrom\) else SignOut\(false\)/, 'Back signs in the account switched away from, or shows the users');
process.stdout.write('PASS: access schedule wiring (10 checks)\n');

// The library header, its dialogs and its settings: Home goes home, the display choices sync, and
// a removed card leaves every view of it
const libraryScene = await readFile('components/Libraries/VisualLibraryScene.bs', 'utf8');
const libraryXml = await readFile('components/Libraries/VisualLibraryScene.xml', 'utf8');
assert.match(libraryScene.match(/function onToolbarKey\([^]*?end function/)[0], /if index = FOCUS_HOME\s+reclaimResources\(\)\s+m\.global\.sceneManager\.callFunc\("goHome"\)/, 'Home goes home rather than back');
assert.match(libraryScene.match(/sub focusFirstPage\(\)[^]*?end sub/)[0], /m\.openedOnHome = true\s+focusToolbarItem\(FOCUS_HOME\)/, 'The screen opens on Home');
for (const icon of ['home', 'sort', 'category_outlined', 'shuffle', 'settings']) {
    assert.match(libraryXml, new RegExp(`<LibraryHeaderButton id="\\w+Button" icon="${icon}" />`), `Classic draws ${icon} from the icon font`);
}
for (const glyph of ['home', 'sort', 'category_outlined', 'filter_list', 'shuffle', 'settings', 'grid_view', 'expand_more', 'expand_less']) {
    assert.ok(glyphNames.includes(glyph), `The icon font has ${glyph}`);
}
assert.match(libraryXml, /<LibrarySortDialog id="displayDialog" visible="false" \/>\s+<LibrarySortDialog id="groupDialog" visible="false" \/>/, 'Display and Group By use the sort dialog\'s list');
assert.doesNotMatch(libraryXml, /LibrarySettingsDialog/, 'The cycling settings dialog is gone');
assert.match(libraryScene, /title: tr\("Group By"\),\s+closeOnPick: true,/, 'A Group By pick closes its dialog');
assert.match(await readFile('components/ItemGrid/LoadItemsTask2.bs', 'utf8'), /Fields: "[^"]*Genres, Studios"/, 'Items carry the genres and studios Group By reads');
assert.match(await readFile('components/ItemGrid/LoadItemsTask2.bs', 'utf8'), /Fields: "[^"]*ProductionYear, OfficialRating, CommunityRating, CriticRating, Status[^"]*"/, 'Items carry the year, ratings and status Emby leaves off unless asked');
assert.match(settingsSyncSource, /\{ pluginKey: "libraryCardTitles", rokuKey: "ui\.library\.cardTitles", type: "bool" \}/, 'Titles Under Posters syncs under Core\'s name');
assert.match(settingsSyncSource, /\{ pluginKey: "libraryPosterSize", rokuKey: "ui\.library\.posterSize", type: "direct" \}/, 'The library poster size syncs under Core\'s name');
assert.match(settingsSyncSource, /\{ pluginKey: "playlistPosterSize", rokuKey: "ui\.library\.playlistPosterSize", type: "direct" \}/, 'The playlist poster size syncs under Core\'s name');
assert.match(settingsSyncSource, /\{ pluginKey: "posterSize", rokuKey: "ui\.posterSize", type: "direct" \}/, 'Card Size syncs both ways under Core\'s name');
assert.match(settingsSyncSource, /\{ pluginKey: "homeImageTypeContinueWatching", rokuKey: "ui\.home\.rowImageType\.resume", type: "imageType" \}/, 'Continue Watching\'s image type syncs on its own key');
assert.match(settingsSyncSource, /\{ pluginKey: "homeRowsImageTypeOverride", rokuKey: "ui\.home\.rowsImageTypeOverride", type: "bool", receiveOnly: true \}/, 'The type for every row only arrives');
assert.equal(findSetting(settingsTree, 'ui.library.cardTitles').default, 'true', 'Titles Under Posters starts on');
assert.equal(findSetting(settingsTree, 'itemgrid.forgetFilters'), null, 'Forget Filters is gone');
assert.doesNotMatch(mainSource, /clearOldLibraryFilters/, 'Filters are no longer wiped at start');
assert.match(mainEventHandlers.match(/sub removeFromLibraryGrid\([^]*?end sub/)[0], /screen\.callFunc\("removeItem", itemId\)/, 'A library takes a removed card out of its own views');
assert.equal((mainEventHandlers.match(/removeFromLibraryGrid\(activeScene, itemID\)/g) ?? []).length, 2, 'Deleting a playlist and leaving My List both use it');
for (const name of ['Group By', 'Decade (Year)', 'Jump to letter', 'Scroll Direction', 'Poster Size', 'Playlist Types', 'Folder View', 'Titles Under Posters', 'Folders First', 'Like', 'Dislike', 'All Libraries']) {
    assert.match(styleStrings, new RegExp(`<source>${name.replace(/[()]/g, '\\$&')}</source>`), `${name} is translated`);
}
process.stdout.write('PASS: library screen wiring (41 checks)\n');

// A sort or filter change keeps the old cards up until the first new page lands, and grouping walks page by page
assert.match(libraryScene.match(/sub onSortApplied\([^]*?end sub/)[0], /holdGrid = m\.grouping = ""[^]*?resetLoadedItems\(holdGrid\)\s+loadInitialItems\(\)/, 'Only an ungrouped grid is held through a sort or filter change');
assert.match(libraryScene.match(/sub ItemDataLoaded\([^]*?end sub/)[0], /if m\.holdingGrid\s+m\.holdingGrid = false\s+m\.grid\.content = m\.data/, 'The first new page takes the old cards\' place');
assert.match(libraryScene.match(/sub loadMoreData\([^]*?end sub/)[0], /if m\.Loading = true or m\.holdingGrid then return[^]*?m\.loadItemsTask\.walk = m\.grouping <> ""/, 'The held cards load no page of their own, and a grouped library tells the task it\'s walking');
assert.match(await readFile('components/ItemGrid/LoadItemsTask2.bs', 'utf8'), /paging = librarySorts\.Paging\(serverTypeOf\(m\.top\.serverUrl\), m\.top\.allServers or myRating or not isItemsRequest, m\.top\.collapseBoxSetItems, m\.top\.walk, m\.top\.startIndex\)/, 'The task pages by the library\'s server, list and walk');
process.stdout.write('PASS: library held grid and paging wiring (4 checks)\n');

// Home rows and the media bar each have their own ratings settings, which sync under the profile's
// names and start where the global ones do, except Home's labels, which start off, and the badges,
// which start on because Home and the media bar always drew them before they had a setting. The media
// bar's switch and sources start where the other apps' do.
const mediaBarRatingsStart = { enabled: 'false', ratingSources: '["stars","imdb","tmdb","tomatoes","metacritic"]' };
const ratingsGlobals = { enabled: 'plugin.mdblist.enabled', ratingSources: 'plugin.mdblist.ratingSources', episodeRatings: 'plugin.tmdb.episodeRatings', showRatingNames: 'plugin.mdblist.showRatingNames', showRatingBadges: 'plugin.mdblist.showRatingBadges' };
const ratingsServerKeys = {
    home: { enabled: 'homeRowsMdblistEnabled', ratingSources: 'homeRowsMdblistRatingSources', episodeRatings: 'homeRowsTmdbEpisodeRatingsEnabled', showRatingNames: 'homeRowsMdblistShowRatingNames', showRatingBadges: 'homeRowsMdblistShowRatingBadges' },
    mediaBar: { enabled: 'mediaBarMdblistEnabled', ratingSources: 'mediaBarMdblistRatingSources', showRatingNames: 'mediaBarMdblistShowRatingNames', showRatingBadges: 'mediaBarMdblistShowRatingBadges' },
};
const mediaBarRatingsGate = 'setting:ui.home.mediaBarMode!=bookshelf&&setting:ui.home.mediaBarMode!=aya&&setting:ui.home.mediaBarMode!=off';
for (const [scope, keys] of Object.entries(ratingsServerKeys)) {
    for (const [name, pluginKey] of Object.entries(keys)) {
        const rokuKey = `ui.${scope}.ratings.${name}`;
        const type = name === 'ratingSources' ? 'jsonArray' : 'bool';
        const keepLocal = name === 'ratingSources' ? ', emptyKeepsLocal: true' : '';
        assert.ok(settingsSyncSource.includes(`{ pluginKey: "${pluginKey}", rokuKey: "${rokuKey}", type: "${type}"${keepLocal} }`), `${rokuKey} syncs as ${pluginKey}`);
        const setting = findSetting(settingsTree, rokuKey);
        const global = findSetting(settingsTree, ratingsGlobals[name]);
        assert.ok(setting, `${rokuKey} has a row`);
        assert.equal(setting.type, global.type, `${rokuKey} is the same kind of row as the global one`);
        const expected = name === 'showRatingBadges' ? 'true' : scope === 'home' && name === 'showRatingNames' ? 'false' : scope === 'mediaBar' && name in mediaBarRatingsStart ? mediaBarRatingsStart[name] : global.default;
        assert.equal(setting.default, expected, `${rokuKey} starts where it should`);
        // MakD draws its scores as plain facts, so labels and badges would do nothing there
        const gate = name === 'showRatingNames' || name === 'showRatingBadges' ? `${mediaBarRatingsGate}&&setting:ui.home.mediaBarMode!=makd` : mediaBarRatingsGate;
        if (scope === 'mediaBar') assert.equal(setting.requires, gate, `${rokuKey} only shows for the styles that draw ratings`);
    }
}
assert.equal(findSetting(settingsTree, 'ui.mediaBar.ratings.episodeRatings'), null, 'The media bar has no episode ratings');
assert.match(syncFunction('PullFromServer'), /if not isValid\(pluginValue\) then continue for\s+if chainLookupReturn\(mapping, "emptyKeepsLocal", false\) and type\(pluginValue\) = "roArray" and pluginValue\.Count\(\) = 0 then continue for/, 'An empty surface list from the server keeps the list on the device');
const ratingsSettingsScreen = await readFile('components/settings/settings.bs', 'utf8');
assert.match(ratingsSettingsScreen, /homeChildren\.push\(settingsSection\("Ratings"\)\)\s+homeChildren\.Append\(homeRatings\)/, 'Home Screen has a Ratings section');
assert.match(ratingsSettingsScreen, /isStringEqual\(selectedItem\.type, "ratingSources"\)\s+openEditor\("ratingSources", selectedItem\)/, 'Every Rating Sources row opens the editor');
for (const [file, scope] of [['components/home/homeRowStack.bs', 'home'], ['components/home/MediaBar.bs', 'mediaBar'], ['components/home/GalleryItem.bs', 'mediaBar']]) {
    const text = await readFile(file, 'utf8');
    assert.doesNotMatch(text, /IsRatingsEnabled\(\)|IsEpisodeRatingsEnabled\(\)|IsRatingSourceEnabled\("\w+"\)|plugin\.mdblist|plugin\.tmdb\.episodeRatings/, `${file} never reads the global ratings settings`);
    assert.match(text, new RegExp(`StyleRatingsRow\\([^,]+, "${scope}"\\)`), `${file} styles its ratings from its own settings`);
}
assert.match(await readFile('components/home/homeRowStack.bs', 'utf8'), /m\.homeRatingsTask\.scope = "home"/, 'Home asks for its own sources');
assert.match(await readFile('components/home/MediaBar.bs', 'utf8'), /m\.mediaBarRatingsTask\.scope = "mediaBar"/, 'The media bar asks for its own sources');
assert.match(await readFile('components/tasks/FetchRatingsTask.bs', 'utf8'), /data: moonfinPlugin\.BuildDisplayRatings\(fetched, scope\)/, 'The cache keeps what the plugin sent, and each surface picks its own sources from it');
assert.match(await readFile('components/tasks/FetchRatingsTask.bs', 'utf8'), /if isValid\(itemData\.SeerrMediaType\) and not inArray\(\["movie", "tv"\], itemData\.SeerrMediaType\) then itemType = ""/, 'A Seerr person or collection card is never rated as the movie with its number');
process.stdout.write('PASS: ratings settings per surface wiring\n');

// The classic info area takes 320 from y 120 and ends above the rows at 450, with the overview's
// three lines 36 apart, and classic cards carry a second line of text, so their rows are taller
const classicHomeXml = await readFile('components/home/Home.xml', 'utf8');
const classicHomeSource = await readFile('components/home/Home.bs', 'utf8');
const classicStackSource = await readFile('components/home/homeRowStack.bs', 'utf8');
const classicDetailsXml = await readFile('components/home/HomeRowDetails.xml', 'utf8');
assert.match(classicHomeXml, /<HomeRowDetails id="detailsSection" translation="\[111, 120\]" \/>/, 'The info area starts below the top nav');
const overviewTop = Number(classicStackSource.match(/const OVERVIEW_TOP = (\d+)/)[1]);
const overviewLine = Number(classicStackSource.match(/const OVERVIEW_LINE_HEIGHT = (\d+)/)[1]);
assert.equal(120 + overviewTop + 3 * overviewLine, 440, 'Three overview lines end above the rows');
assert.match(classicStackSource, /m\.homeRows\.translation = \[homeRowsLeft\(\), m\.homeRowInfoOverlay \? 450 : 170\]/, 'The rows stay at 450 under the info area, and sit higher without it');
// Growing classic cards keep a margin left of the focused card inside the list, so the list moves
// left by it and the cards stay at 111
assert.match(classicStackSource, /if m\.homeRows\.growsCards then return 111 - homeCards\.GROW_MARGIN\n    return 111/, 'The rows start left of the cards by the growth margin');
assert.match(classicStackSource, /m\.detailsSection\.visible = m\.homeRowInfoOverlay/, 'The info area shows only while the focused row shows it');
assert.match(await readFile('source/utils/misc.bs', 'utf8'), /function showsHomeRowInfoOverlay\(\) as boolean\s+if isModernHomeRows\(\) then return false\s+return get_user_setting_bool\("ui\.home\.rowInfoOverlay", true\)/, 'Only Classic rows show the info area, and it is on until turned off');
assert.match(await readFile('settings/settings.json', 'utf8'), /"title": "Home Row Info Overlay",\s+"description": "Show title and metadata when browsing home rows",\s+"settingName": "ui\.home\.rowInfoOverlay",\s+"glyph": "info_outline",\s+"requires": "setting:ui\.home\.rowsStyle=v1",\s+"type": "bool",\s+"default": "true"/, 'Home Row Info Overlay is offered with Classic rows and starts on, as in Core');
assert.match(await readFile('source/utils/settingsSync.bs', 'utf8'), /pluginKey: "homeRowInfoOverlay", rokuKey: "ui\.home\.rowInfoOverlay", type: "bool"/, 'Home Row Info Overlay syncs with the plugin under the key Core and Smart-TV use');
for (const text of ['Home Row Info Overlay', 'Show title and metadata when browsing home rows']) assert.ok(previewStrings.includes(`<source>${text}</source>`), `${text} is translated`);
assert.match(classicHomeSource.match(/sub reload\(\)[^]*?end sub/)[0], /applyRowKinds\(\)\s+m\.homeRows\.callFunc\("reloadHomeRows"\)/, 'New row types set up the focus ring, the focus card and the Carousel panels again when Settings closes');
assert.match(await readFile('components/home/HomeRows.bs', 'utf8'), /const CLASSIC_CAPTION_ROOM = 118\s+const MODERN_CAPTION_ROOM = 123\s+const MODERN_INFO_ROOM = 292/, 'Rows keep room under the cards for three caption lines, and Modern rows for the focused card\'s details');
assert.match(classicDetailsXml, /<RatingsRow id="homeRatings"[^>]*singleLine="true"/, 'Home shows its ratings as single line chips');
process.stdout.write('PASS: classic home info area wiring\n');

// Each Home row draws by its own type, and the info area follows the focused row's Details
const rowTypesLayOut = homeRowsSource.match(/sub layOutRow\([^]*?end sub/)[0];
assert.match(rowTypesLayOut, /if m\.hosted = true and not isSeerrFilterRow\(rowId\) then typeId = ""\s+drawn = homeRowTypes\.DrawnAs\(m\.rowTypes, typeId\)/, 'A row draws by its own type, and a hosted row by All rows');
assert.match(rowTypesLayOut, /row\.carousel = row\.modernCards and drawn\.kind = "carousel"/, 'Only a Carousel row with details draws its panel');
assert.match(homeRowsSource.match(/sub startHomeRowsLoading\(\)[^]*?end sub/)[0], /m\.rowTypes = homeRowTypes\.Current\(\)/, 'Home reads the row types once per load');
assert.match(homeRowsSource.match(/sub setRowItemSize\(\)[^]*?end sub/)[0], /if row\.modernCards and row\.details then room = m\.infoRoom/, 'Only a Modern row with Details on keeps room for them under its cards');
assert.match(await readFile('source/utils/homeCards.bs', 'utf8'), /return settingsSync\.ImageTypeName\(homeRowTypes\.ImageTypeFor\(rt, rowId\), homeRowTypes\.DefaultImageType\(rowId\)\)/, 'A row\'s image type comes from its row type');
assert.match(await readFile('components/home/HomeItem.bs', 'utf8'), /if isValid\(parentRow\) and parentRow\.hasField\("modern"\) then m\.modernEnabled = parentRow\.modern/, 'A card draws the captions of its own row\'s type');
assert.match(classicStackSource.match(/^sub showRowFocus\(\)[^]*?^end sub/m)[0], /m\.modernFocusCard\.showDetails = focusedRow\.details <> false[^]*?followBand\(focusedRow\)/, 'The focus card and the info area follow the focused row\'s Details');
assert.match(classicStackSource.match(/^sub showRowFocus\(\)[^]*?^end sub/m)[0], /if homeBackdropUrl\(focusedItem\.json \?\? \{\}\) = "" then clearFocusedItemBackdrop\(\)/, 'A card with no art takes the last card\'s backdrop down');
assert.match(classicStackSource.match(/^sub followBand\([^]*?^end sub/m)[0], /band = row\.details = true and row\.modern <> true/, 'Only a Classic row with Details on shows the info area');
assert.match(classicStackSource.match(/^sub applyRowKinds\(\)[^]*?^end sub/m)[0], /kinds = homeRowTypes\.DrawnKinds\(homeRowTypes\.Current\(\)\)/, 'The focus card and Carousel panels are set up while any row draws them');
const rowTypesScreen = await readFile('components/settings/settings.bs', 'utf8');
assert.match(rowTypesScreen.match(/sub applyRadioChoice\([^]*?^end sub/m)[0], /choice = homeRowTypes\.ChoiceOf\(selectedSetting\.settingName\)\s+if isValid\(choice\)\s+keepRowTypeChoice\(choice, selectedValue\)/, 'A row type or image type pick goes to the row types');
assert.match(rowTypesScreen.match(/sub boolSettingChanged\([^]*?^end sub/m)[0], /keepRowTypeChoice\(choice, not selectedSetting\.default\)/, 'and so does a Details switch');
assert.match(rowTypesScreen.match(/sub keepRowTypeChoice\([^]*?^end sub/m)[0], /homeRowTypes\.Keep\(rt, tmpSettings, m\.global\.session\.user\.id\)[^]*?syncSettingToServer\(homeRowTypes\.SETTING, homeRowTypes\.Encode\(rt\)\)[^]*?m\.homeRowsSwitched = true/, 'A pick saves the row types with the old fields, syncs them and has Home lay its rows out again');
assert.match(rowTypesScreen, /if isValid\(selectedItem\.settingName\) and selectedItem\.settingName = "ui\.home\.rowImageTypes"\s+m\.rowTypesScreen = selectedItem\s+selectedItem\.children = rowTypeRows\(homeRowTypes\.Current\(\)\)/, 'Row Type opens All rows and a page for each row');
assert.match(rowTypesScreen, /takeSettings\(configTree, \["ui\.home\.rowsStyle", "ui\.home\.modernCardsOnMyMediaRow", "ui\.home\.rowInfoOverlay"\]\)/, 'The old style, My Media and Info Overlay rows give way to Row Type');
const rowTypesSync = await readFile('source/utils/settingsSync.bs', 'utf8');
assert.match(rowTypesSync.match(/function PullFromServer\(\)[^]*?end function/)[0], /syncedRowTypes = homeRowTypes\.Decode\(profile\.homeRowTypes\)\s+if isValid\(syncedRowTypes\) then homeRowTypes\.Keep\(homeRowTypes\.WithServerFields\(syncedRowTypes, sentRowFields, homeRowTypes\.StoredValues\(syncUserId\), homeRowTypes\.CatalogueIds\(\)\), tmpSettings, syncUserId\)/, 'Synced row types land with what an older version changed in the old fields on top');
assert.match(rowTypesSync.match(/function PreparePush\([^]*?end function/)[0], /if rokuKey = homeRowTypes\.SETTING then return settingsSync\.ProfilePush\(settingsSync\.RowTypesProfile\(\)\)/, 'Saved row types go out with the old fields they work out to');
assert.match(rowTypesSync.match(/function FullProfile\(\)[^]*?end function/)[0], /profileData\["homeRowTypes"\] = rowTypesJson/, 'and with the whole profile');
const rowTypesPreview = await readFile('components/settings/SettingsLivePreview.bs', 'utf8');
assert.match(rowTypesPreview.match(/function homeRowsFields\([^]*?end function/)[0], /if isValid\(choice\) and values\.DoesExist\(focusKey\) then rt = homeRowTypes\.WithChoice\(rt, choice, values\[focusKey\]\)[^]*?look = homeRowsPreview\.Look\(rows\[i\], rt, sizeName, infoRoom\)/, 'The preview draws each row by its type, with the pick being tried');
for (const text of ['All rows', 'Follow All rows', '{0} right now', 'Follow All rows ({0})', 'Details on', 'Details off', 'Card image for this row']) assert.ok(previewStrings.includes(`<source>${text}</source>`), `${text} is translated`);
process.stdout.write('PASS: per-row Home types wiring\n');

// Home and the media bar
assert.match(await readFile('source/utils/misc.bs', 'utf8'), /defaultPadding = 360/, 'Modern rows default to the smallest padding');
assert.match(await readFile('source/utils/misc.bs', 'utf8'), /return \(padding - 10\) \* 2/, 'Classic rows sit 10 closer');
const mediaBarTaskWiring = await readFile('components/home/MediaBarTask.bs', 'utf8');
assert.match(mediaBarTaskWiring, /while running\.count\(\) < 6 and nextSource < parentIds\.count\(\) and \(dated or items\.count\(\) < m\.top\.featuredCount \* 2\)/, 'The media bar reads six sources at a time, stops random reads at twice what it shows, and reads every source for dated feeds');
assert.match(mediaBarTaskWiring, /pool = readSources\(shuffleArray\(parentIds\), query, excludedGenreNames\)/, 'It reads its sources in a shuffled order');
assert.match(mediaBarTaskWiring, /parentIds = filterIdsBySelection\(libraryIds, selectedLibraryIds\)\s+parentIds\.append\(selectedCollectionIds\)/, 'Every source reads the picked libraries and collections together');
assert.match(mediaBarTaskWiring.match(/sub keepFetched\([^]*?end sub/)[0], /parentalControls\.WithoutUnratedOrBlockedItems\(fetched\)/, 'Library titles on the media bar drop unrated ones once a rating is blocked');
assert.match(mediaBarTaskWiring, /episodeBatches = readSources\(parentIds, episodeQuery, \[\], "\/Items\/", true, true, false\)/, 'New Releases reads episodes without the unrated filter, since episodes rarely carry a rating of their own');
for (const file of ['components/JFOverhang.bs', 'components/Sidebar.bs']) {
    assert.match(await readFile(file, 'utf8'), /callFunc\("getActiveScene"\)\?\.subtype\(\), "Home"\)\s+m\.top\.itemSelected = "homeAgain"/, `${file} tells Home it was pressed on Home`);
}
assert.match(await readFile('components/home/Home.bs', 'utf8'), /selectedItem = "homeAgain"\s+m\.homeRows\.callFunc\("updateHomeRows"\)\s+if isValid\(m\.mediaBar\) then m\.mediaBar\.callFunc\("drawNewSet"\)/, 'Home pressed on Home draws a new media bar set');
const mediaBarWiring = await readFile('components/home/MediaBar.bs', 'utf8');
assert.match(mediaBarWiring, /if newSet and allItems\.count\(\) = 0 then return/, 'An empty new set keeps the one showing');
assert.match(mediaBarWiring, /if item\.id <> m\.failedBannerId then art = bannerArtUrl\(item\)/, 'Banner art that failed falls back to the backdrop');
assert.match(mediaBarWiring.match(/sub restartAutoAdvance\(\)[^]*?end sub/)[0], /m\.autoAdvanceTimer\.control = "stop"\s+if m\.top\.visible and m\.top\.isInFocusChain\(\) and not m\.trailerCovered and not m\.isPaused then m\.autoAdvanceTimer\.control = "start"/, 'Auto advance only runs while the bar shows with focus and Home is in front, and gives the slide a full turn when it does');
assert.match(mediaBarWiring.match(/sub onMediaBarFocusChanged\(\)[^]*?end sub/)[0], /if focused <> m\.barFocused\s+m\.barFocused = focused\s+restartAutoAdvance\(\)/, 'Focus leaving the bar stops the slides, and coming back gives the slide a full turn');
assert.match(mediaBarWiring.match(/sub onVisibilityChanged\([^]*?end sub/)[0], /restartAutoAdvance\(\)/, 'Auto advance stops while Home hides the bar under the rows');
assert.match(mediaBarWiring.match(/sub startAutoAdvanceTimer\(\)[^]*?end sub/)[0], /restartAutoAdvance\(\)/, 'A set that loads while the bar is hidden or covered waits before moving on');
assert.match((await readFile('components/home/mediaBarTrailer.bs', 'utf8')).match(/sub setTrailerCovered\([^]*?end sub/)[0], /restartAutoAdvance\(\)/, 'Auto advance stops while another screen covers Home');
{
  const init = mediaBarWiring.match(/sub init\(\)[^]*?end sub/)[0];
  const styled = init.indexOf('applyCurrentStyle()');
  assert.ok(init.indexOf('m.currentIndex = 0') < styled && init.indexOf('m.mediaBarItems = []') < styled && init.indexOf('trailerInit()') < styled, 'Aya and Banner check the trailer while their style is applied, so the slide and trailer state come first');
}
assert.match(mediaBarWiring.match(/sub loadMediaBarItems\(\)[^]*?end sub/)[0], /m\.loadSkipped = mode = "off" or mode = "" or kidsMode\.Enabled\(\)\s+if m\.loadSkipped then return\s+m\.mediaBarTask = createObject\("roSGNode", "MediaBarTask"\)/, 'Nothing is fetched for the bar while it is off or Kids Mode is on');
assert.match(mediaBarWiring.match(/sub onMediaBarModeChanged\([^]*?end sub/)[0], /if m\.loadSkipped then loadMediaBarItems\(\)/, 'Turning the bar back on loads the titles it skipped');
assert.match(mediaBarWiring.match(/sub onVisibilityChanged\([^]*?end sub/)[0], /if isVisible and m\.loadSkipped then loadMediaBarItems\(\)/, 'Home showing the bar after Kids Mode loads the titles it skipped');
assert.match(mediaBarWiring.match(/sub onMediaBarRatingsLoaded\([^]*?end sub/)[0], /if not isValid\(current\) or not isStringEqual\(current\.id, event\.getRoSGNode\(\)\.itemId\) then return/, 'Ratings only land on the title they were asked for, even after a reload starts the slides over');
for (const [logo, handler, flip] of [
    ['logoImage', 'onFeaturedLogoStatus', /showFeaturedLogo\(status = "ready"\)/],
    ['ayaLogo', 'onAyaLogoStatus', /showAyaLogo\(status = "ready"\)/],
    ['bannerLogo', 'onBannerLogoStatus', /m\.bannerTitle\.visible = not ready/],
]) {
    assert.match(mediaBarWiring, new RegExp(`m\\.${logo}\\.observeFieldScoped\\("loadStatus", "${handler}"\\)`), `The bar watches ${logo} load`);
    assert.match(mediaBarWiring.match(new RegExp(`sub ${handler}\\(\\)[^]*?end sub`))[0], flip, `A ${logo} that fails to load gives its place to the title`);
    assert.match(mediaBarWiring, new RegExp(`m\\.${logo}\\.loadStatus <> "failed"`), `A ${logo} that already failed leaves the title up when its slide comes back`);
}
{
  const treeWiring = await readFile('components/home/mediaBarTree.bs', 'utf8');
  assert.match(treeWiring.match(/sub applyBarTreeStyle\(\)[^]*?end sub/)[0], /m\.featuredRelease\.opacity = m\.barTreeBlocks\.DoesExist\("release"\) \? 1\.0 : 0\.0/, 'A tree without a release block keeps the label out, trailer or not');
  assert.match(treeWiring.match(/sub releaseBarTree\(\)[^]*?end sub/)[0], /m\.featuredRelease\.opacity = 1\.0/, 'Moonfin gets its label back once the tree stops drawing');
  assert.match(mediaBarWiring.match(/sub onNewReleasesLoaded\([^]*?end sub/)[0], /m\.featuredRelease\.release = release\s+' [^\n]*\s+layoutBarTree\(\)/, 'A label that arrives after the slide is drawn gets its room in the tree');
}
assert.match((await readFile('components/home/mediaBarTrailer.bs', 'utf8')).match(/sub onTrailerVideoState\(\)[^]*?end sub/)[0], /markTrailerUnavailable\(\)\s+if m\.isPaused then return\s+advanceSlide\(1\)\s+' [^\n]*\s+restartAutoAdvance\(\)/, 'A trailer that ends leaves paused slides where they are, and otherwise gives the next slide a full turn');
{
  const slides = mediaBarWiring + (await readFile('components/home/mediaBarTrailer.bs', 'utf8'));
  assert.equal((slides.match(/(galleryAdvance|bookshelfAdvance)\(/g) || []).length, 4, 'Every slide move goes through advanceSlide, so each style turns the same way');
  for (const handler of ['fillBar', 'onMediaBarModeChanged']) {
    assert.match(mediaBarWiring.match(new RegExp(`sub ${handler}\\([^]*?end sub`))[0], /showSet\(\)/, `${handler} lays the slides out through showSet`);
  }
  for (const handler of ['onMediaBarDataLoaded', 'onSavedSetLoaded']) {
    assert.match(mediaBarWiring.match(new RegExp(`sub ${handler}\\([^]*?end sub`))[0], /fillBar\(/, `${handler} fills the bar through fillBar`);
  }
}
{
  const trailerWiring = await readFile('components/home/mediaBarTrailer.bs', 'utf8');
  const routine = (text, name) => text.match(new RegExp(`^(?:sub|function) ${name}\\([^]*?^end (?:sub|function)`, 'm'))[0];
  assert.match(routine(mediaBarWiring, 'onKeyEvent'), /^function onKeyEvent\(key as string, press as boolean\) as boolean\s+' [^\n]*\s+if key = KeyCode\.OK and not barButtonsShown\(\) then return onOkKey\(press\)\s+if not press then return false/, 'OK on a slide waits for its release, while MakD\'s buttons still take it as it is pressed');
  assert.match(mediaBarWiring, /const OK_HOLD_TO_PLAY = 0\.5/, 'Half a second of OK counts as a long press');
  assert.match(routine(mediaBarWiring, 'onOkKey'), /if press\s+if not isValid\(m\.okPressedAt\)\s+m\.okPressedAt = UpTime\(0\)\s+if isValid\(m\.autoAdvanceTimer\) then m\.autoAdvanceTimer\.control = "stop"\s+end if\s+return true\s+end if\s+if not isValid\(m\.okPressedAt\) then return true\s+held = UpTime\(0\) - m\.okPressedAt\s+m\.okPressedAt = invalid\s+restartAutoAdvance\(\)\s+openSlide\(held >= OK_HOLD_TO_PLAY\)/, 'A long press plays the title, a short one opens it, a release with no press seen does nothing, and the slide holds still in between');
  assert.match(routine(mediaBarWiring, 'onMediaBarFocusChanged'), /m\.okPressedAt = invalid/, 'A press made before focus moved is forgotten');
  assert.match(routine(mediaBarWiring, 'openSlide'), /if play and not item\.isExternal\s+playSlide\(\)\s+return/, 'A title from an outside list only ever opens');
  assert.match(routine(mediaBarWiring, 'playSlide'), /item = currentSlideItem\(\)\s+if not isValid\(item\) or item\.isExternal then return/, 'Play reaches the title on screen in every style, the gallery included');
  assert.match(routine(mediaBarWiring, 'onMakdKey'), /if kind = "play"\s+playSlide\(\)/, 'MakD\'s Play button plays the same way');
  assert.match(routine(mediaBarWiring, 'bookshelfAdvance'), /target = m\.currentIndex \+ direction\s+if target < 0 or target >= m\.mediaBarItems\.count\(\) then return/, 'The bookshelf stops at its first and last book');
  assert.doesNotMatch(routine(mediaBarWiring, 'bookshelfAdvance'), /\bmod\b/, 'The bookshelf never turns round');
  assert.match(trailerWiring, /const TRAILER_RESOLVE_HOLD = 20/, 'A slide waits up to 20 seconds for its trailer');
  assert.match(routine(trailerWiring, 'refreshTrailer'), /m\.trailerPhase = "resolving"\s+m\.trailerResolvingSince = UpTime\(0\)/, 'The wait for a trailer is timed from when it is first asked for');
  assert.match(routine(trailerWiring, 'trailerStillResolving'), /return m\.trailerPhase = "resolving" and isValid\(item\) and item\.id = m\.trailerItemId and UpTime\(0\) - m\.trailerResolvingSince < TRAILER_RESOLVE_HOLD/, 'Only the slide on screen waits for its own trailer');
  assert.match(routine(mediaBarWiring, 'onAutoAdvance'), /if m\.trailerHolding or trailerStillResolving\(\) then return/, 'Auto advance holds while the trailer is on its way');
  assert.match(routine(mediaBarWiring, 'atFirstSlide'), /if m\.mediaBarMode = "gallery" then return m\.galleryCurrentPage = 0 and m\.galleryActiveIndex = 0\s+return m\.currentIndex = 0/, 'The gallery\'s first slide is the first panel on its first page');
  assert.match(routine(mediaBarWiring, 'onKeyEvent'), /if isValid\(sidebar\) and \(buttonsShown or atStart\)\s+sidebar\.setFocus\(true\)\s+return true\s+end if\s+if atStart and not buttonsShown then return true\s+advanceSlide\(-1\)/, 'Left only reaches the sidebar from the first slide and never turns back round, except past MakD\'s first button');
  const ratingsRowFile = await readFile('source/utils/ratingsRow.bs', 'utf8');
  assert.match(routine(mediaBarWiring, 'processItem'), /item\.criticRating <= 100 and moonfinPlugin\.IsRatingSourceEnabled\("tomatoes", "mediaBar"\)\s+processed\.criticScore = Int\(item\.criticRating\)/, 'The critic score is kept when it is in range and its source is picked');
  assert.match(ratingsRowFile, /source: "tomatoes"[^\n]*GetIconPath\("tomatoes", \{ score: item\.criticScore \}\)/, 'The critic score sits beside the community rating');
  assert.match(ratingsRowFile, /if mine\.source = source then shared = true\s+end for\s+if not shared then entries\.push\(rating\)/, 'The title\'s own score wins over the plugin\'s for the same source');
  for (const [render, own] of [['renderFeaturedRatings', 'featuredOwnRatings'], ['renderBannerRatings', 'bannerOwnRatings']]) {
    assert.match(routine(mediaBarWiring, render), new RegExp(`ratingsRow\\.WithPlugin\\(m\\.${own} \\?\\? \\[\\], pluginRatings\\)`), `${render} shows the critic score`);
  }
  assert.match(routine(mediaBarWiring, 'setupGalleryPages'), /ownRatings: ratingsRow\.TitleScores\(item\)/, 'Each gallery panel carries the title\'s own scores');
  assert.match(await readFile('components/home/GalleryItem.bs', 'utf8'), /m\.galleryRatings\.ratingsData = \{ data: data\.ownRatings \?\? \[\] \}/, 'The gallery shows the critic score');
  assert.match(routine(await readFile('components/settings/SettingsLivePreview.bs', 'utf8'), 'ratingsFields'), /IsRatingSourceEnabled\("stars", scope\) then[^]*?IsRatingSourceEnabled\("tomatoes", scope\) then/, 'The preview drops a score whose source is off, as the bar does');
  assert.match(routine(mediaBarWiring, 'makdFactList'), /hasCritic = isValid\(item\.criticScore\)/, 'MakD reads the same critic score');
  assert.match(routine(mediaBarWiring, 'setupBookshelfPages'), /blendColor: galleryGlow\.ForGenres\(item\.genres\)/, 'Each book takes its color from its genres, as the gallery does');
  assert.doesNotMatch(routine(mediaBarWiring, 'setupBookshelfPages'), /Rnd\(/, 'A book\'s color never changes from one set to the next');
  const barSettings = await readFile('components/settings/settings.bs', 'utf8');
  assert.match(routine(barSettings, 'settingConditionMet'), /if key = "ui\.home\.mediaBarMode"\s+value = LCase\(themeTrees\.DrawnMediaBarMode\(settings\)\)/, 'The media bar\'s rows follow the style it is drawn in');
  assert.match(routine(barSettings, 'boolSettingChanged'), /if selectedSetting\.settingName = screenLayout\.MEDIA_BAR_SWITCH_SETTING then dependsOn = "ui\.home\.mediaBarMode"\s+if selectedSetting\.settingName = screenLayout\.SWITCH_SETTING then dependsOn = "ui\.itemdetail\.style"\s+refreshDependentRows\(selectedSetting\.settingName, dependsOn\)/, 'Turning a theme layout on or off redraws the rows that follow the drawn style');
  assert.match(routine(barSettings, 'settingConditionMet'), /else if key = "ui\.itemdetail\.style"\s+value = LCase\(detailSettingsStyle\(\)\)/, 'The Details rows follow the style their settings do');
  const detailRowGates = await readFile('settings/settings.json', 'utf8');
  for (const [name, gate, why] of [
    ['ui.backdrop.detailBlurAmount', 'setting:ui.itemdetail.style!=frost&&setting:ui.itemdetail.style!=quickLook', 'Background Blur hides on the styles that ignore it'],
    ['ui.itemdetail.expandedTabs', 'setting:ui.itemdetail.pickedStyle!=classic&&setting:ui.itemdetail.pickedStyle!=marquee', 'Expanded Tabs follows the picked style even under a layout tree'],
    ['ui.itemdetail.useSeriesThumbnails', 'setting:ui.itemdetail.style!=spotlight', 'Use Series Thumbnails hides on Spotlight'],
    ['ui.itemdetail.minimalistEpisodeDetails', 'setting:ui.itemdetail.style=minimalist', 'Minimalist Episode Details shows only on Minimalist']
  ]) {
    assert.match(detailRowGates, new RegExp(`"settingName": "${name.replace(/\./g, '\\.')}",[^}]*"requires": "${gate.replace(/\./g, '\\.')}"`), why);
  }
  assert.match(routine(barSettings, 'detailSectionRows'), /detailSectionLayout\.Offered\(pickedDetailStyle\(\), GetSeerrConfig\(\)\.enabled, themeTrees\.Draws\("details"\), themeTrees\.Draws\("person"\)\)/, 'With a theme tree on, the section switches list both the tree\'s and the picked style\'s');
  assert.match(routine(barSettings, 'settingDescription'), /settingItem\.settingName = "ui\.itemdetail\.style" and themeTrees\.Draws\("details"\)/, 'The style picker says what it still draws while a tree is on');
  assert.match(routine(barSettings, 'showSection'), /not settingRequirementMet\(item\.requires\) then continue for\s+' [^\n]+\s+adjustDetailsBackdropBlurItem\(item\)\s+adjustDetailButtonsCapItem\(item\)/, 'The blur and button rows reword themselves each time the page redraws');
}
{
  const routine = (text, name) => text.match(new RegExp(`^(?:sub|function) ${name}\\([^]*?^end (?:sub|function)`, 'm'))[0];
  const season = await readFile('components/tvshows/SeasonDetails.bs', 'utf8');
  assert.match(routine(season, 'onKeyEvent'), /if m\.seasonOverview\.hasFocus\(\)\s+if key = KeyCode\.OK\s+m\.global\.sceneManager\.callFunc\("standardDialog"/, 'A Classic season opens a long overview in full');
  assert.match(routine(season, 'overviewOpens'), /m\.seasonOverview\.visible and m\.seasonOverview\.isTextEllipsized/, 'and only takes focus when the overview runs past its lines');
  assert.match(season, /ratingsRow\.Merge\(ratingsRow\.ServerEntries\(json\), \[\]\)/, 'A Classic season draws its scores in the ratings row');
  assert.doesNotMatch(routine(season, 'seasonFacts'), /CommunityRating|CriticRating/, 'and leaves them off its facts line');
  for (const style of ['Minimalist', 'Stage', 'Frost']) {
    assert.match(await readFile(`components/details/${style}ItemDetails.bs`, 'utf8'), /nouveauLayout\.ShowsSeasonTabs\(m\.seasonNumbers\.count\(\), isSeason\(\)\)/, `${style} shows a tab for a show's only season`);
  }
  assert.match(routine(await readFile('components/details/StageItemDetails.bs', 'utf8'), 'focusChainStop'), /if m\.seasonNumbers\.count\(\) = 1 and not onEpisodeRail\(\) then return false/, 'and its remote goes past that tab to the episodes, with Up from them reaching it');
  const minimalist = await readFile('components/details/MinimalistItemDetails.bs', 'utf8');
  assert.match(routine(minimalist, 'onKeyEvent'), /if m\.seasonBar\.visible and m\.seasonNumbers\.count\(\) > 1\s+focusSeasonBar\(\)/, 'as does Minimalist from its buttons');
  assert.match(minimalist, /m\.top\.observeField\("seerrButtonsStale", "onMinimalistSeerrStale"\)/, 'Minimalist redraws its Seerr buttons when they go stale');
  assert.match(routine(minimalist, 'showSeerrSeasons'), /seerrStatus: chainLookupReturn\(season, "json\.SeerrStatus", 0\)/, 'and its Seerr season cards carry their status');
  const quickLook = await readFile('components/details/QuickLookItemDetails.bs', 'utf8');
  assert.match(routine(quickLook, 'seerrDot'), /color = seerrStatusPills\.DotColor\(status\)/, 'Quick Look takes its Seerr dots from the theme');
  assert.match(routine(quickLook, 'buildSeasonCards'), /season\.status >= SEERR_MEDIA_PENDING and season\.status <= SEERR_MEDIA_AVAILABLE/, 'and a season nobody asked for has none');
  assert.doesNotMatch(await readFile('components/details/SpotlightItemDetails.xml', 'utf8'), /UpNextCard/, 'Spotlight carries no up next card it never shows');
  assert.match(routine(await readFile('components/details/ItemDetails.bs', 'utf8'), 'updatePlayedIndicator'), /playedState\.PlaceProgressBar\(/, 'The Classic poster shows how far in the viewer is');
  assert.match(await readFile('components/extras/ExtrasItem.bs', 'utf8'), /playedState\.PlaceProgressBar\(m\.top\.findNode\("progressTrack"\), m\.top\.findNode\("progressFill"\)/, 'and so do its rows');
  assert.match(routine(await readFile('components/extras/ExtrasRowList.bs', 'utf8'), 'addExtrasRows'), /for each group in extraKinds\.Groups\(extras\)/, 'Classic gives each kind of extra its own row');
  const modern = await readFile('components/details/ModernItemDetails.bs', 'utf8');
  assert.match(routine(modern, 'showExtrasTabs'), /for each group in extraKinds\.Groups\(extras\)/, 'and Modern its own tab');
  assert.match(routine(modern, 'buildSeasonTabs'), /for each group in extraKinds\.Groups\(extras\)/, 'on a season too');
  assert.match(routine(await readFile('components/details/detailPopulationHost.bs', 'utf8'), 'layoutMetadataRow'), /if dotted then m\.metaSeparators\.removeChildIndex\(m\.metaSeparators\.getChildCount\(\) - 1\)/, 'A facts line that wraps leaves no dot at the end of a line');
  const frost = await readFile('components/details/FrostItemDetails.bs', 'utf8');
  assert.match(routine(frost, 'showHeader'), /show = toString\(itemData\.SeriesName\)\.Trim\(\)[^]*episodeLabels\.ItemCode\(itemData\)[^]*showLine\.push\(episodeCode\)/, 'Frost names the show over a season or an episode, with the episode number');
  assert.match(routine(frost, 'layoutHero'), /if m\.frostShowLine\.visible[^]*m\.titleNode\.translation = \[0, y\]/, 'and puts the title under it');
  for (const file of ['components/details/detailMetadataHost.bs', 'components/details/NouveauItemDetails.bs']) {
    const populate = routine(await readFile(file, 'utf8'), file.includes('Nouveau') ? 'populateEpisodeMetadata' : 'populateSeasonMetadata');
    assert.match(populate, /setFieldText\("tagline", taglineText\(itemData\)\)/, `${file} gives seasons and episodes their tagline`);
  }
}
{
  const keys = mediaBarWiring.match(/function onKeyEvent\([^]*?end function/)[0];
  assert.doesNotMatch(keys, /autoAdvanceTimer\.control/, 'Keys restart auto advance through restartAutoAdvance, so its rules for hidden, covered and paused hold');
  assert.equal((keys.match(/restartAutoAdvance\(\)/g) || []).length, 4, 'Left, Right, the trailer skip and the Play key all restart auto advance the same way');
}
const homeRowsWiring = await readFile('components/home/HomeRows.bs', 'utf8');
assert.match(homeRowsWiring, /m\.emptySections\[sectionTitle\] = true/, 'A section that comes back empty is remembered');
assert.equal((homeRowsWiring.match(/if not sectionExists\(sectionName\) and not knownEmpty\(sectionName\)/g) || []).length, 10, 'Every placeholder skips a section known to be empty');
assert.match(homeRowsWiring, /const EAGER_SECTION_COUNT = 8\s+const NEAR_ROWS_ABOVE = 2\s+const NEAR_ROWS_BELOW = 5\s+const LATE_ROW_LOADS = 3/, 'Picked rows past the first eight wait for focus to come near');
assert.match(homeRowsWiring, /if holdsBack\(i, sectionName\)\s+holdBack\(sectionName\)/, 'Held back rows only get a placeholder');
assert.match(homeRowsWiring, /m\.top\.observeField\("rowItemFocused", "loadRowsNearFocus"\)/, 'Held back rows load as focus comes near');
{
  const home = await readFile('components/home/Home.bs', 'utf8');
  assert.doesNotMatch(home, /m\.homeRows\.(un)?observeField\("rowItemFocused"/, "Home watches the rows' focus scoped, so taking its own watch off while focus is restored leaves the one that loads held back rows");
  assert.equal((home.match(/m\.homeRows\.observeFieldScoped\("rowItemFocused", "onItemFocusChanged"\)/g) || []).length, 2, 'Home watches the focus from init and again once focus is restored');
  assert.match(home, /m\.homeRows\.unobserveFieldScoped\("rowItemFocused"\)\s+(' [^\n]*\s+)*m\.homeRows\.observeFieldScoped\("rowItemFocused", "pointFollowers"\)/, 'Taking its watch off while it restores focus puts the seasonal followers, which share its scope, straight back');
  assert.match(await readFile('components/home/homeFollowers.bs', 'utf8'), /m\.homeRows\.observeFieldScoped\("rowItemFocused", "pointFollowers"\)/, 'The followers watch the rows\' focus from Home\'s scope');
}
assert.match(homeRowsWiring, /if task\.state = "run" or task\.rowRunning\s+task\.unobserveField\(field\)\s+task\.rowRerun = true/, 'A row task that stopped but still holds its slot runs again once it frees it, so it is never counted twice');
assert.match(homeRowsWiring, /sub startLabels\(\)\s+if m\.labelIdsWaiting\.count\(\) = 0 or m\.labelIdsAsked\.count\(\) > 0 then return/, 'A label request waits for the last answer, so the ids still out are never dropped');
assert.match(homeRowsWiring, /index = getOriginalSettingIndexForNode\(child, matchers\) \* 1000\s+libraryOrder = m\.libraryRowOrder\[child\.title\]/, "Each library's row sorts by the library order the build read, not where its saved copy was painted");
assert.match(homeRowsWiring, /m\.libraryRowOrder\[sectionName\] = request\.order/, 'Every Recently Added and Recently Released row records its library order');
assert.match(homeRowsWiring, /if cached\.cacheSig = "" or fresh\.getChild\(0\)\.cacheSig <> cached\.cacheSig then return false/, 'Cached cards are kept only when the fresh items are the ones they were painted from');
assert.match(homeRowsWiring, /row\.fromCache = true\s+if isString\(record\.sig\) then row\.cacheSig = record\.sig/, 'A cached row carries the signature of the items it was painted from');
assert.match(homeRowsWiring, /m\.expectedRowCount \+= started - MULTI_SERVER_LATEST_ROWS/, "A server's Recently Added estimate is corrected to the rows it really started, so the build doesn't wait for rows that never come");
assert.doesNotMatch(homeRowsWiring, /contentTasks\["nextUp"\]\.control = "STOP"/, 'Next Up ends on its own, so its cache write is never cut off');
assert.match(await readFile('source/api/silo/SiloSession.bs', 'utf8'), /reg\.Flush\(\)\s+' [^\n]*\s+silo\.ForgetMemos\(\)\s+end sub/, 'A sign-out clears the memo after the login is gone');
assert.match(await readFile('source/utils/startupPrefetch.bs', 'utf8'), /startupPrefetch\.SendSilo\(m\)\s+m\.inflight\.Delete\(url\)/, 'A taken Silo prefetch holds its place until its answer is in');
assert.match(await readFile('components/home/LoadItemsTask.bs', 'utf8'), /itemsSig = homeCache\.Signature\(items\) \+ "@" \+ toString\(cacheRow\.order\)/, 'A saved row moved by a library reorder is saved again');
const syncWiring = await readFile('source/utils/settingsSync.bs', 'utf8');
for (const key of ['imdb', 'tmdb', 'seerr']) {
    assert.match(syncWiring, new RegExp(`\\{ pluginKey: "${key}RowsSortBy", rokuKey: "${key}\\.rowsSortBy", type: "direct" \\}`), `The ${key} sort syncs`);
    assert.match(syncWiring, new RegExp(`\\{ pluginKey: "${key}RowsSortOrder", rokuKey: "${key}\\.rowsSortOrder", type: "direct" \\}`), `The ${key} sort order syncs`);
}
assert.match(syncWiring, /if source = "seerr" then return settingsSync\.SliderRowFromSection\(section, serverKey\)/, 'A Seerr slider section from the server becomes a slider row');
assert.match(syncWiring, /if not homeRowLayout\.IsSliderRow\(id\) then order\.push\(id\)/, 'Slider rows stay out of the flat order');
process.stdout.write('PASS: home and media bar wiring\n');

// Seerr requests
assert.match(await readFile('components/home/LoadItemsTask.bs', 'utf8'), /if ownTitles then found = hydrateSeerrRecords\(found, endpoint = "\/api\/v1\/request"\)/, 'Recently Added, request and watchlist cards take their titles and art from the details');
const seasonDetailsWiring = await readFile('components/tvshows/SeasonDetails.bs', 'utf8');
assert.match(seasonDetailsWiring, /loadSeerrBlock\(json\)/, 'A season page looks its series up in Seerr');
assert.match(seasonDetailsWiring, /if Left\(action, 5\) = "seerr"/, 'and hands its Seerr buttons to the request flow');
assert.match(await readFile('source/utils/seerrDetailHost.bs', 'utf8'), /initialSeason/, 'Report Issue starts on the season or episode it was opened from');
assert.match(await readFile('source/utils/seerrButtons.bs', 'utf8'), /seerrRequestRules\.Cancelable\(requests, true, CanManageRequests\(permissions\), CurrentSeerrUserId\(\)\)/, 'Cancel only shows for a request the viewer can take back');
assert.match(await readFile('source/utils/seerrButtons.bs', 'utf8'), /seerrButtons\.Entry\("seerrManage", "[^"]+", tr\("Get a different release"\), "seerrDifferentRelease"\)/, 'Get a different release rides in the Manage Requests slot, so the synced arrangement needs no new id');
assert.match(await readFile('components/details/detailButtonHost.bs', 'utf8'), /seerrButtons\.Candidates\(m\.seerrDetails, seerrMediaType\(\), seerrSwapQueue\(\)\)/, 'The detail row hands the arr queue to its Seerr buttons');
assert.match(await readFile('source/utils/seerrButtons.bs', 'utf8'), /if not isSiloServer\(\) and CanCreateIssues\(permissions\) and seerrButtons\.Reportable\(mediaInfo\)/, "Seerr's Report Issue is never offered on Silo, which takes reports itself");
for (const file of ['components/details/detailButtonHost.bs', 'components/tvshows/SeasonDetails.bs']) {
    assert.match(await readFile(file, 'utf8'), /seerrButtons\.SiloReport\(m\.siloIssueStatus\)/, `${file} offers Silo's Report Issue without a Seerr lookup`);
}
const requestController = await readFile('components/seerr/SeerrRequestController.bs', 'utf8');
assert.match(requestController, /sub restoreRequestFocus\(\)[^]*?not inScene\(returnTo\)[^]*?host\.findNode\(returnTo\.id\)[^]*?returnTo = replacement \?\? host/, 'A sheet closed after its host drew the buttons again finds the replacement');
assert.equal((requestController.match(/restoreRequestFocus\(\)\s+m\.top\.getScene\(\)\.removeChild/g) || []).length, 2, 'Both request dialogs and sheets return focus before removal');
assert.match(await readFile('source/utils/seerrDetailHost.bs', 'utf8'), /function seerrSwapQueue\(\) as dynamic\n    if isValid\(m\.seerrSeries\) then return invalid\n    if IsSeerrSeriesPart\(seerrItemJson\(\)\) then return invalid/, 'Only the title\'s own page offers a release swap, never a season or episode page');
assert.match(await readFile('components/seerr/SeerrAPITask.bs', 'utf8'), /if usePluginRoot then urlTransfer\.RetainBodyOnError\(true\)/, 'A plugin endpoint keeps its error body, so a swap can tell a download already gone from a failure');
assert.match(await readFile('components/seerr/SeerrRequestsScreen.bs', 'utf8'), /sub loadArrQueues\(entries as object\)\n    ' [^\n]+\n    if m\.tab = "issues" then return/, 'The Issues tab reads no arr queues');
assert.match(await readFile('source/api/MoonfinPlugin.bs', 'utf8'), /arrQueueAvailable: result\.arrQueueAvailable \?\? false/, 'Ping keeps whether Moonbase reads the arr queue, false on older plugins');
const browseWiring = await readFile('components/seerr/SeerrGenreBrowseScreen.bs', 'utf8');
assert.match(browseWiring, /const SEERR_POSTER_SIZE_SETTING = "ui\.seerr\.posterSize"/, 'The browse screen keeps a poster size of its own');
assert.doesNotMatch(syncWiring, /ui\.seerr\.posterSize/, 'and it stays on the device');
assert.match(browseWiring, /libraryCard\.PosterSize\(get_user_setting\(SEERR_POSTER_SIZE_SETTING\), library\)/, 'It follows the library size until one is picked');
assert.match(await readFile('source/utils/seerrButtons.bs', 'utf8'), /canHd and seerrRequestRules\.PartRequestable\(part, false\)\) or \(can4k and seerrRequestRules\.PartRequestable\(part, true\)/, 'Request Collection needs a requestable film on a permitted track');
assert.doesNotMatch(browseWiring, /collection/i, 'and a collection opens on the details page rather than the browse screen');
assert.match(browseWiring, /"sortBy": sortValue\(\)/, 'Browse quotes sortBy, since a bare key reaches Seerr lowercased on the device');
const requestsWiring = await readFile('components/seerr/SeerrRequestsScreen.bs', 'utf8');
assert.match(requestsWiring, /if status = SEERR_REQUEST_PENDING and m\.canManageRequests then return \["approve", "decline"\]/, 'A moderator answers a pending request from its poster');
assert.match(requestsWiring, /chainLookupReturn\(entry, "requestedBy\.id", -1\) = m\.seerrUserId then return \["cancel"\]/, 'and anyone else can take back their own');
const seerrButtonsWiring = await readFile('source/utils/seerrButtons.bs', 'utf8');
assert.match(seerrButtonsWiring, /offersHd = seerrButtons\.Requestable\(hdStatus\) and CanRequestHd\(permissions, mediaType\)/, 'HD is only offered to a viewer who may ask for it');
assert.match(seerrButtonsWiring, /return CanRequestHd\(permissions, mediaType\) and CanRequest4K\(permissions, mediaType\)/, 'and the switch between tracks needs both');
assert.match(requestController, /if CanRequestHd\(permissions, m\.top\.mediaType\)\s+ShowRequestDialog\(false, [^\n]+\)\s+else if CanRequest4K\(permissions, m\.top\.mediaType\)\s+ShowRequestDialog\(true, false\)/, 'A season defaults to HD and only falls back to a track the viewer may use');
const seerrHostWiring = await readFile('source/utils/seerrLookup.bs', 'utf8');
assert.match(await readFile('components/PersonDetails.bs', 'utf8'), /sub loadSeerrPerson\(\)[^]*?m\.favoriteButtonGroup\.visible = false[^]*?onSeerrTargetChanged\(\)/, 'Classic uses the same lookup and hides the unavailable favorite action');
assert.match(seerrHostWiring, /askLibrary\(\{ path: `Items\/\$\{libraryId\}`/, 'A Seerr title the library has is looked up there');
assert.match(seerrHostWiring, /askLibrary\(\{ path: "Persons", params: \{ searchTerm: name/, 'and a Seerr person by name');
assert.match(seerrHostWiring, /item\._seerrPageTmdbId = tmdbId[^]*?m\.top\.selectedItem = node/, 'and either opens as the library\'s own page');
assert.match(await readFile('source/MainEventHandlers.bs', 'utf8'), /seerrPageTmdbId = chainLookupReturn\(selectedItem, "json\._seerrPageTmdbId", ""\)[^]*?removeScene", activeScene\)/, 'which takes the Seerr page\'s place');
assert.match(seerrHostWiring, /sub showSeerrNotFound\(\)[^]*?tr\("Media not found on Seerr"\)[^]*?observeField\("wasClosed", "onSeerrNotFoundClosed"\)/, 'A Seerr page that fails to load says so and closes');
assert.match(await readFile('source/utils/screenPicker.bs', 'utf8'), /detailsScreen\.observeFieldScoped\("studioSelected", "onSeerrStudioPicked"\)/, 'A studio on a Seerr page opens Seerr\'s browse from any screen');
assert.match(await readFile('components/details/QuickLookItemDetails.bs', 'utf8'), /ShowSeerrDetails\(m\.top\.seerrTarget, "ModernItemDetails"\)/, 'Quick Look\'s full Seerr page is listened to like any other');
assert.match(await readFile('components/details/detailButtonHost.bs', 'utf8'), /and config\.action <> "personDisplay" and config\.action <> "trailer" then return/, 'A Seerr page keeps Display and the trailer');
process.stdout.write('PASS: Seerr request wiring\n');

const modernWiring = await readFile('components/details/ModernItemDetails.bs', 'utf8');
assert.match(modernWiring, /else if not m\.extrasTabsBuilt\n(?:\s*'.*\n)*\s*m\.rowlessTabs = true\n\s*buildTabsFromContent\(CreateObject\("roSGNode", "ContentNode"\)\)/, 'Modern puts up the tabs a title fills itself when no rows come');
assert.match(modernWiring, /sub onExtrasContentReady\(\)\n    if m\.tabsBuilt and not m\.rowlessTabs then return/, 'and rows that come late still add theirs');
assert.match(await readFile('components/details/StageItemDetails.bs', 'utf8'), /if m\.currentScrollY < 0 and m\.focusZone <> "buttons" and m\.buttonGroups\.count\(\) > 0\n\s*toActions\(\)/, 'Back leaves a scrolled page with no actions');
for (const file of ['components/details/StageItemDetails.bs', 'components/details/MarqueeItemDetails.bs']) {
    assert.match(await readFile(file, 'utf8'), /if m\.overflowMenu\.visible then return false\n    if personDisplayOpen\(\) then return true/, `${file} keeps keys from the page behind an open Display dialog`);
}
const screenHostWiring = await readFile('components/details/detailScreenHost.bs', 'utf8');
assert.doesNotMatch(screenHostWiring.match(/sub OnScreenShown[^]*?\nend sub/)[0], /scrollContentTo\(0\)/, 'A details page comes back scrolled where it was left');
assert.match(await readFile('components/userDataHost.bs', 'utf8'), /m\.global\.observeFieldScoped\("userDataChanged", "onUserDataChanged"\)[^]*?m\.global\.unobserveFieldScoped\("userDataChanged"\)/, 'A screen watches watched and favorite changes through a scoped observer it can let go');
for (const file of ['components/details/detailScreenHost.bs', 'components/PersonDetails.bs', 'components/tvshows/SeasonDetails.bs']) {
    assert.match(await readFile(file, 'utf8'), /sub OnScreenClosed\(\)\n    releaseUserData\(\)/, `${file} lets go of it once closed`);
}
assert.match(await readFile('source/MainEventHandlers.bs', 'utf8'), /refreshed = ItemMetaDataForServer\(serverData, seriesID\)[^]*?if isValid\(refreshed\) then currentScene\.itemContent = refreshed/, 'A show is refreshed from its own server and a failed refresh keeps the page');
assert.match(await readFile('components/details/ItemDetails.bs', 'utf8'), /else if key = KeyCode\.DOWN\n\s*if extrasRowCount\(\) > 0\n\s*focusExtrasGrid\(\)/, 'Classic never moves the remote into an empty extras grid');
process.stdout.write('PASS: details focus and lifecycle wiring\n');

assert.match(await readFile('components/details/FrostItemDetails.bs', 'utf8'), /sub enterContent\(\)[^]*?if isValid\(spot\)\s+focusSpot\(spot\)\s+else\n(?:\s*'.*\n)*\s*frostToActions\(\)/, 'Frost keeps the remote on the toolbar when the tab has nothing to focus');
assert.match(modernWiring, /m\.titleNode\.visible = isEpisode\(\) or isSeason\(\) or not hasLogo/, 'Modern spells out a season\'s name under the show logo');
assert.match(await readFile('components/details/NouveauItemDetails.bs', 'utf8'), /if hasLogo and \(isSeason\(\) or isEpisode\(\)\)\n[^]*?m\.companionTitle\.visible = true/, 'Nouveau puts an episode\'s name beside the show logo');
assert.match(await readFile('components/details/NouveauItemDetails.xml', 'utf8'), /<Label id="companionTitle"[^>]*wrap="true" maxLines="2"/, 'on up to two lines');
const marqueeWiring = await readFile('components/details/MarqueeItemDetails.bs', 'utf8');
assert.match(marqueeWiring, /if section = "collections" then return m\.sectionData\.parentCollections\.count\(\) > 0/, 'Marquee knows when a title is in a collection');
assert.match(marqueeWiring, /else if section = "collections"\n\s*addPartOfRail\(\)/, 'and draws the collections it is in');
assert.match(marqueeWiring, /sub addPartOfRail\(\)[^]*?collections\.push\(collection\.items\[0\]\)[^]*?addPosterRail\(tr\("Part of"\), collections\)/, 'as one card each');
assert.match(await readFile('source/utils/themeChrome.bs', 'utf8'), /sub GlowTitle\([^]*?for each field in \["translation", "clippingRect"\]\s+title\.unobserveFieldScoped\(field\)\s+title\.observeFieldScoped\(field, "onGlowTitleMoved"\)/, 'The title glow watches where its title goes');
process.stdout.write('PASS: details style wiring\n');

// Details
const trackHostWiring = await readFile('components/details/detailTrackHost.bs', 'utf8');
assert.match(trackHostWiring, /trackMemory\.RememberedSubtitle\(trackMemory\.Load\(\)/, 'The details screen shows a remembered subtitle as chosen');
assert.match(trackHostWiring, /SetDefaultAudioTrack\(itemData, false\)/, 'and a new version starts from the server\'s audio rather than a remembered one');
assert.match(trackHostWiring, /playback\.preferAudioDescription`", false\)\) then preferredAudioTrackIndex = trackLabels\.FindOriginalAudioIndex\(itemData\.mediaStreams, itemData, true\)\n        if preferredAudioTrackIndex < 0 then preferredAudioTrackIndex = trackLabels\.FindOriginalAudioIndex\(itemData\.mediaStreams, itemData\)\n/, 'With audio description preferred, details picks the described original track before the plain one, as playback does');
assert.match(trackHostWiring, /rememberTrack\("audio", m\.top\.selectedAudioStreamIndex\)/, 'An audio pick on details is remembered');
assert.match(await readFile('components/manager/ViewCreator.bs', 'utf8'), /m\.view\.callFunc\("applySubtitle", m\.selectedSubtitle\)/, 'A subtitle pick in the player goes through the same path as the quick toggle');
assert.match(await readFile('components/video/VideoPlayerView.bs', 'utf8'), /trackMemory\.Remember\(m\.top\.videoId, m\.top\.showID, "subtitle", choice\.Index/, 'and is remembered');
assert.match(await readFile('components/ItemGrid/LoadVideoContentTask.bs', 'utf8'), /not rememberedSubtitle and toBoolean/, 'A remembered subtitle isn\'t dropped by the text only setting');
const pickerSource = await readFile('source/utils/screenPicker.bs', 'utf8');
assert.match(pickerSource, /if kind = "playlist" then return "ModernItemDetails"/, 'A playlist opens in Modern under every style but Classic');
assert.match(pickerSource, /stages = \{ "stage": "StageItemDetails", "premiere": "PremiereItemDetails", "frost": "FrostItemDetails" \}\s+if stages\.DoesExist\(style\) then return titleKind \? stages\[style\] : "ModernItemDetails"/, 'Stage, Premiere and Frost draw the video and collection pages and hand the rest to Modern');
assert.match(pickerSource, /if screen = "" then screen = screenPicker\.ScreenFor\(kind\)\s+detailsScreen = CreateObject\("roSGNode", screen\)/, 'A title only in Seerr goes through the same pick');
for (const file of ['NouveauItemDetails', 'StageItemDetails', 'PremiereItemDetails']) {
  const details = await readFile(`components/details/${file}.bs`, 'utf8');
  // Stage builds its parts in addSections
  const rebuild = details.match(/sub rebuildSections\(\)[^]*?\nend sub/)[0] + (details.match(/sub addSections\([^]*?\nend sub/)?.[0] ?? '');
  assert.match(rebuild, /releaseRails\(\)/, `${file} keeps its rails for addRail to reuse when it rebuilds`);
  assert.doesNotMatch(rebuild, /m\.sectionsGroup\.removeChildrenIndex/, `${file} doesn't throw its rails away when it rebuilds`);
  assert.match(rebuild, /dropUnusedRails\(\)/, `${file} lets go of the rails it didn't use again`);
}
const addRail = (await readFile('components/details/NouveauItemDetails.bs', 'utf8')).match(/sub addRail\([^]*?\nend sub/)[0];
assert.match(addRail, /m\.railPool\.DoesExist\(signature\)[^]*?callFunc\("clearFocus"\)/, 'A reused rail comes over with no card lit');
assert.match(addRail, /callFunc\("clearFocus"\)\s+node\.callFunc\("resetPlacement"\)/, 'A reused rail goes back to where it opened, not where it was last scrolled');
const nouveauRail = await readFile('components/details/nouveau/NouveauRail.bs', 'utf8');
assert.match(nouveauRail, /sub resetPlacement\(\)\s+placeTrack\(0\)\s+if m\.startIndex > 0 then placeStart\(m\.startIndex\)/, 'Resetting a rail puts its track back at its start card');
assert.match(addRail, /if signature <> "" then signature = kind \+ railLook\(\) \+ signature/, 'A spec that cannot be written out is never matched to another rail, and a rail drawn under other theme or Seerr badge settings is built again');
assert.match(await readFile('components/details/StageItemDetails.bs', 'utf8'), /cards\.push\(\{ title: item\.title, sdPosterUrl: item\.sdPosterUrl/, "Stage's Seerr cards carry the title's values, not its node, so a rebuild can reuse their rail");
assert.match(pickerSource, /if style = "quickLook" and titleKind and choice\.inQuickLook <> true then return "QuickLookItemDetails"\s+return "ModernItemDetails"/, 'Quick Look draws Stage\'s pages in its drawer, and what the drawer opens and every other page is Modern');
assert.match(await readFile('components/data/SceneManager.bs', 'utf8'), /if not drawsOverScene\(newGroup\) then currentGroup\.visible = false/, 'The screen under the drawer stays showing');
for (const file of ['ModernItemDetails', 'SpotlightItemDetails', 'MinimalistItemDetails']) {
    assert.match(await readFile(`components/details/${file}.bs`, 'utf8'), /if picksItemOnScreen\(/, `${file} plays the episode on screen when it's picked from its own list`);
}
assert.match(await readFile('components/extras/ExtrasRowList.bs', 'utf8'), /m\.top\.playOnScreen = true/, 'and so does the Classic episode row');
assert.match(await readFile('components/details/detailButtonHost.bs', 'utf8'), /if itemType <> "episode" and itemType <> "season" then return invalid/, 'A season leads back to its series too');
const seasonWiring = await readFile('components/tvshows/SeasonDetails.bs', 'utf8');
assert.match(seasonWiring, /buttonLayout\.Arrange\(offered, m\.global\.session\.user\.settings\[DETAIL_ORDER_SETTING\], m\.global\.session\.user\.settings\[DETAIL_HIDDEN_SETTING\]\)/, 'The Classic season row follows the button order and hidden buttons');
assert.match(seasonWiring, /buttonLayout\.CountSplit\(configs\.count\(\)/, 'and the button count');
assert.match(seasonWiring, /action: "goToSeries"/, 'and offers Go to Series');
const seasonOpen = await readFile('source/ShowScenes.bs', 'utf8');
assert.match(seasonOpen.match(/function CreateSeasonDetailsGroup\([^]*?end function/)[0], /return CreateSeasonDetailsGroupByID\(series\.id, season\.id, invalid, season\)/, 'Both season paths open the season the same way');
assert.match(seasonOpen.match(/sub fillOwnPage\([^]*?end sub/)[0], /group\.itemContent = metaData\s+if group\.isSubtype\("SeasonDetails"\)\s+group\.objects = lists\.episodes/, 'and the Classic one hands the season over before its episodes');
assert.match(await readFile('components/details/detailButtonHost.bs', 'utf8'), /button\.id <> "extrasButton" then exit for/, 'Extras never folds behind More');
assert.match(syncWiring, /\{ pluginKey: "personPageSortOption", rokuKey: "ui\.itemdetail\.personSortOption", type: "direct" \}/, 'The person page sort follows the account');
assert.match(syncWiring, /\{ pluginKey: "personPageGroupItems", rokuKey: "ui\.itemdetail\.personGroupItems", type: "bool" \}/, 'and so does grouping repeated roles');
const personShowScenes = await readFile('source/ShowScenes.bs', 'utf8');
assert.match(personShowScenes.match(/function newOwnScreen\([^]*?end function/)[0], /if not inArray\(\["SeasonDetails", "PersonDetails", "ArtistDetails", "AlbumDetails", "PlaylistDetails"\], screen\)/, 'A person opens in the person tree or the chosen detail style, with Classic keeping its own screen');
assert.match(personShowScenes.match(/function pushDetailsPage\([^]*?end function/)[0], /else if fixedKind\s+group = newOwnScreen\(kind, screenPicker\.ScreenFor\(kind\)\)/, 'and the screen is picked for its kind');
assert.match(personShowScenes, /function CreateSeerrPersonView\([^]*?ShowSeerrDetails\(\{ tmdbId: tmdbId, mediaType: "person" \}\)/, 'and a Seerr person goes through the same pick');
const personButtonHost = await readFile('components/details/detailButtonHost.bs', 'utf8');
assert.match(personButtonHost, /= "person" and \(personDisplayForKids or not kidsMode\.Enabled\(\)\)\s+arranged = withPersonDisplay\(arranged\)/, 'A person page puts Display beside Favorite, outside Kids Mode except on Nouveau');
assert.match(personButtonHost, /if buttonAction = "personDisplay"\s+handleScreenButtonAction\(buttonAction\)\s+return/, 'and Display opens without the page reloading after');
assert.match(await readFile('components/details/NouveauItemDetails.bs', 'utf8'), /addArrangedButtons\(\[favoriteCandidate\([^\n]*\)\], true\)/, 'Nouveau keeps Display in Kids Mode');
const personHost = await readFile('components/personCreditsHost.bs', 'utf8');
assert.match(personHost, /entries = personCredits\.SortCards\(entries, personCredits\.SortOption\(\)\)/, 'The library filmography follows the Display sort');
assert.match(personHost, /personCredits\.SortCredits\(personCredits\.Shaped\(usable, isCrew, group\), option\)/, 'and Seerr credits are grouped and sorted the same way');
assert.match(personHost, /function shownSeerrCredits\(credits as object\) as object\s+option = personCredits\.SortOption\(\)\s+group = personCredits\.GroupsRoles\(\)/, 'A person drawn from Seerr alone follows the Display options too');
assert.match(personHost, /lists\.Append\(shownSeerrCredits\(seerrData\)\)/, 'through the shared rails');
assert.match(personHost, /if IsItemBlacklisted\(credit\) then continue for/, 'and leaves out titles Seerr blocklisted');
const modernPerson = await readFile('components/details/ModernItemDetails.bs', 'utf8');
assert.match(modernPerson, /if isPerson\(\)\s+renderPersonContent\(itemData\)\s+return/, 'A person on the Modern page skips everything a playable title loads');
assert.match(modernPerson, /if isPerson\(\)\s+addArrangedButtons\(\[favoriteCandidate\(m\.top\.itemContent\.json\)\]\)\s+return true/, 'and its row is Favorite and Display');
assert.match(modernPerson, /for each rail in personCreditRails\([^\n]*\)[^]*?pushSection\(rail\.items, [^\n]*rail\.title/, 'Its tabs are the person\'s credit rails');
assert.match(modernPerson, /for each entry in rail\.items\s+prepareCreditCard\(entry\)/, 'Modern uses the same role and guest captions on every credit rail');
assert.match(personHost, /caption = json\.PersonRole \?\? ""\s+if caption = "" then caption = json\.SeerrCredit/, 'Library and Seerr roles both appear before years');
assert.match(personHost, /movies: tr\("Movies"\),\s+series: tr\("Series"\)/, 'led by Movies and Series');
for (const file of ['ModernItemDetails', 'SpotlightItemDetails', 'NouveauItemDetails', '../PersonDetails']) {
    assert.match(await readFile(`components/details/${file}.bs`, 'utf8'), /if personDisplayOpen\(\) then return true/, `${file} leaves the keys to the Display dialog while it's up`);
}
assert.match(await readFile('components/details/NouveauItemDetails.bs', 'utf8'), /sub personDisplayChanged\(\)\s+if m\.top\.subtype\(\) = "LayoutItemDetails" then borrowPersonBackdrop\(\)[^]*?sub borrowPersonBackdrop\(\)\s+if m\.personBackdropPicked = true/, 'A person on a theme layout borrows a title\'s backdrop once');
const spotlightPerson = await readFile('components/details/SpotlightItemDetails.bs', 'utf8');
assert.match(await readFile('components/details/SpotlightCards.bs', 'utf8'), /else if itemType = "person"\s+return \["filmography", "appearances", "crew"\]/, 'A Spotlight person gets Filmography, Appearances and Crew cards');
assert.match(spotlightPerson, /if isPerson\(\)\s+addArrangedButtons\(\[favoriteCandidate\(m\.top\.itemContent\.json\)\]\)\s+return true/, 'with Favorite and Display beside it');
assert.match(spotlightPerson, /if not isPerson\(\) or isValidAndNotEmpty\(itemData\.BackdropImageTags\) then setBackdropImage/, 'A person never gets their headshot as a backdrop');
assert.match(await readFile('components/seerr/SeerrPoster.bs', 'utf8'), /if itemData\.hasField\("seerrCredit"\) then credit = itemData\.seerrCredit/, 'A Seerr credit card names the part under the title');
process.stdout.write('PASS: details wiring\n');

// Libraries, sign in and accounts
assert.match(itemMenuTask, /op = "hideFromResume"[^]*?params = \{ UserId: taskUserId\(\), Hide: "true" \}[^]*?UserItems\/\$\{itemId\}\/HideFromResume`, params\), "POST"\)/, 'Hiding sends the resume request')
assert.match(itemMenuHostSource, /if response\.success and response\.request\.op = "played" then itemMenuPatchUserData/, 'Only a play state change clears local progress')
const calendarTask = await readFile('components/home/LoadItemsTask.bs', 'utf8');
assert.match(calendarTask, /day = calendarEntries\.DayOfText\(when\)\s+if day >= today/, 'A Radarr release stays on the row through its own day');
assert.match(calendarTask, /start = calendarEntries\.DateText\(calendarEntries\.TodayNumber\(\) - 1\)/, 'and the calendar is read from a day early, so all of today comes back in any time zone');
assert.match(await readFile('components/genres/GenresScreen.bs', 'utf8'), /allServers: genreData\.unified = true/, 'A merged genre opens on every server');
assert.match(libraryScene, /if m\.top\.genreFilter\.allServers = true\s+m\.loadItemsTask\.allServers = true\s+m\.loadItemsTask\.genreNames/, 'asking each one by name');
assert.match(libraryScene, /server = libraryServer\(\)\s+m\.loadItemsTask\.serverUrl = server\.serverUrl/, 'A library from another server is read from that server');
assert.match(await readFile('components/ItemGrid/LoadItemsTask2.bs', 'utf8'), /serverParams\.StartIndex = offsets\[key\] \?\? 0[^]*?m\.top\.serverOffsets = offsets/, 'and each server pages on from its own last page');
const pinGateFlow = await readFile('source/ShowScenes.bs', 'utf8');
assert.match(pinGateFlow, /record = signInPin\.Refresh\(before\)\s+signInPin\.SaveIfChanged\(userId, before, record\)\s+if not signInPin\.IsEnabled\(record\) then return "passed"/, 'The PIN gate asks the server before it shows');
assert.match(pinGateFlow, /if password <> "" then signInPin\.NoteProvedSignIn/, 'A password sign in proves who the account is');
assert.match(pinGateFlow, /forgottenName = signInPin\.TakeForgottenUsername\(m\.global\.session\.server\.url\)/, 'and Forgot PIN lands on that sign in');
assert.match(await readFile('source/Main.bs', 'utf8'), /if pinGate = "forgot"[^]*?unset_setting\("active_user"\)[^]*?goto app_start/, 'Forgot PIN signs the account out to sign in again');
const pinSettings = await readFile('components/settings/settings.bs', 'utf8');
assert.match(pinSettings, /if selectedSetting\.settingName = SIGN_IN_PIN_ENABLED_KEY\s+if signInPin\.IsEnabled\(signInPinRecord\(\)\)\s+openSignInPinFlow\("disable"\)/, 'Turning the PIN off asks for it first');
assert.doesNotMatch(pinSettings, /lockBehindPin/, 'and turning it on no longer locks the app straight away');
process.stdout.write('PASS: libraries and sign in wiring\n');

const guideSource = await readFile('components/liveTv/guide/LiveTvGuide.bs', 'utf8');
const guideDialog = guideSource.match(/sub showProgramDialog\([^]*?end sub/)[0];
assert.match(guideDialog, /id: "record"[^]*id: "seriesSettings"[^]*id: "recordSeries"[^]*id: "favorite"[^]*id: "watch"[^]*id: "close"/, 'The program dialog keeps Record, Series Settings, Record Series, Favorite, Watch and Close in order');
assert.match(guideDialog, /if seriesTimer and not timer and not ended then note = tr\("The series recording will skip this showing"\)/, 'A showing the series rule passes over says so');
assert.match(guideSource.match(/sub onDialogAction\([^]*?end sub/)[0], /if not liveTvGuide\.HasTimer\(program\)\s+recordProgram\(program\)/, 'Record on a program with no timer goes through the Record prompt');
const playerSource = await readFile('components/video/VideoPlayerView.bs', 'utf8');
assert.match(playerSource.match(/sub recordAiringProgram\([^]*?end sub/)[0], /CreateObject\("roSGNode", "RecordAiring"\)/, 'The player records through the same Record prompt');
assert.match(playerSource.match(/sub onPrewarmLoaded\([^]*?end sub/)[0], /tag\.cold = true and tag\.revision <> m\.recordingRevision then refreshCarouselRecordings\(\)/, 'A recording changed during the carousel\'s first load is read again');
assert.match((await readFile('components/video/OSD.bs', 'utf8')).match(/function liveCandidates\([^]*?end function/)[0], /if m\.top\.recordable[^]*"record"[^]*"info"/, 'The live row puts Record before Info while the program airs');
const recordingsSource = await readFile('components/liveTv/recordings/LiveTvRecordings.bs', 'utf8');
assert.match(recordingsSource.match(/function applyTimers\([^]*?end function/)[0], /if read < m\.timerReads\.applied then return false/, 'An older schedule read cant replace a newer one');
assert.match(recordingsSource, /else if response\.kind = "cancelTimer"\s+'[^\n]*\s+m\.timerReads\.started\+\+\s+m\.timerReads\.applied = m\.timerReads\.started/, 'A read started before a cancel cant bring the timer back');
assert.match((await readFile('source/api/Items.bs', 'utf8')).match(/function searchMedia\([^]*?end function/)[0], /if includePrograms\s+liveTv = api\.items\.Get\(\{[^}]*"IncludeItemTypes": "LiveTvProgram"/, 'Search only asks for Live TV programs when it is told to');
assert.match((await readFile('components/search/SearchResults.bs', 'utf8')).match(/sub onViewsLoaded\([^]*?end sub/)[0], /isStringEqual\(view\.LookupCI\("CollectionType"\), "livetv"\) then m\.searchTask\.liveTv = true/, 'Search adds Live TV programs only on a server with a Live TV library');
process.stdout.write('PASS: Live TV recording wiring (10 checks)\n');

// Held seeking, the second subtitle track and live rewind
const heldPlayer = await readFile('components/video/VideoPlayerView.bs', 'utf8');
assert.match(heldPlayer, /seconds = hold\.direction \* heldSeek\.SecondsFor\(hold\.base, hold\.count\)/, 'A held key steps by the growing hold step');
assert.match(heldPlayer, /function onKeyEvent\(key as string, press as boolean\) as boolean\s+'[^\n]*\s+if not press and \(key = KeyCode\.LEFT or key = KeyCode\.RIGHT\) then endHeldSeek\(\)/, 'and lets go when the key comes up, before anything else can take the release');
assert.match(heldPlayer, /custom = m\.global\.session\.user\.settings\["playback\.subs\.custom"\] = true or m\.top\.secondarySubtitleIndex >= 0/, 'A second track has the player draw the first one too');
assert.match(heldPlayer, /if secondary\s+m\.subtitleOffsetOverlay\.limit = SECONDARY_DELAY_LIMIT_MS/, 'The offset panel stops the second track five seconds out');
assert.match(await readFile('components/manager/ViewCreator.bs', 'utf8'), /if m\.view\.callFunc\("offersSecondarySubtitles"\)\s+m\.subtitleSelector\.mode = "slot"/, 'The Subtitles button asks which track first while a second one is on offer');
const subtitleSettings = await readFile('components/settings/settings.bs', 'utf8');
assert.match(subtitleSettings, /"playback\.subs\.language", "playback\.subs\.secondary\.enabled", "playback\.subs\.secondary\.language", "playback\.subs\.fallbackLanguage"/, 'The secondary settings sit after the default language');
assert.match(heldPlayer, /m\.liveWindow = liveWindow\.WindowFor\(m\.top\.duration, liveHoldback\(\)\)/, 'A live stream works out its rewind window from the duration and the live point Roku first played it at');
assert.match(heldPlayer, /sub jumpToLive\(\)[^]*?m\.top\.seek = 999999/, 'Jump to Live seeks past the end, which Roku holds at its live point');
assert.match(heldPlayer, /sub updateLiveWindow\(\)\s+noteLivePoint\(\)\s+m\.liveWindow = /, 'The window moves to the live point the moment it is noted');
assert.match(heldPlayer, /m\.liveStartup = \{ playedAt: invalid, done: false, holdback: invalid \}\s+'[^\n]*\s+m\.liveWindow = invalid\s+m\.osd\.liveWindow = invalid\s+m\.osd\.liveRewind = false/, 'A new live stream drops the last one\'s window before anything can seek by it');
process.stdout.write('PASS: held seek, secondary subtitle and live rewind wiring (10 checks)\n');

// Back from Watch Parties goes one step: settings stays open under the screen, and the screen leaves
// the stack before it says it closed, so settings takes focus after the screen under it has
const partySettings = await readFile('components/settings/settings.bs', 'utf8');
const partyScreen = await readFile('components/watchParty/WatchPartiesScreen.bs', 'utf8');
assert.match(partySettings, /selectedItem\.settingName = "watchParty\.open"\s+openWatchParties\(\)/, 'Open Watch Parties keeps settings open');
assert.doesNotMatch(partySettings.match(/sub openWatchParties\(\)[^]*?end sub/)[0], /dismissPanel/, 'and doesn\'t dismiss it');
assert.match(partySettings, /sub onWatchPartiesClosed\(event as object\)[^]*?m\.top\.visible = true[^]*?m\.settingsMenu\.setFocus\(true\)/, 'Closing the screen brings settings back on its row');
assert.match(partyScreen, /sub closeScreen\(\)\s+m\.global\.sceneManager\.callFunc\("popScene"\)\s+m\.top\.closed = true/, 'The screen pops itself before it says it closed');
assert.match(partyScreen, /if key = KeyCode\.BACK\s+closeScreen\(\)\s+return true/, 'BACK on the room list closes it');
assert.match(partyScreen, /if key = KeyCode\.BACK then closeScreen\(\)/, 'and so does BACK in the lobby');
process.stdout.write('PASS: Watch Parties back navigation (6 checks)\n');

// A party's item plays alone, focus after Remove and Back, and the screen's keyboard handing focus back
const partyPlayer = await readFile('components/video/VideoPlayerView.bs', 'utf8');
assert.match(partyPlayer, /if queuePos = 0 and queueCount <= 1 and not wpActive\(\)/, 'A party player doesn\'t queue the season around its episode');
assert.match(await readFile('components/ItemGrid/LoadVideoContentTask.bs', 'utf8'), /if isValid\(video\.showID\) and not partyItem/, 'and the load doesn\'t queue the next episodes for it');
assert.match((await readFile('components/watchParty/WatchPartyPanel.bs', 'utf8')).match(/sub runAction\([^]*?end sub/)[0], /act\("remove", "Remove", \{ "member_id": arg \}\)\s+'[^\n]*\s+wpRowsPark\("people"\)/, 'Remove parks focus on the people heading');
assert.match(partyScreen, /if isReturning then m\.wpRows\.focus = -1/, 'Back from the player starts the lobby on its first button');
assert.match(partyScreen.match(/sub releaseKeyboard\(\)[^]*?end sub/)[0], /m\.top\.setFocus\(true\)/, 'The screen takes focus back when its keyboard closes');
process.stdout.write('PASS: Watch Parties player and focus wiring (5 checks)\n');

// The audio offset: Offset in the audio picker opens the offset panel for the audio, closing it saves
// the device's offset and loads the title again with it, and a load with an offset plays Moonbase's
// moved stream on the title's own clock, with its subtitles and reports following that clock
const offsetPicker = await readFile('components/movies/AudioSelector.bs', 'utf8');
const offsetViews = await readFile('components/manager/ViewCreator.bs', 'utf8');
const offsetPlayer = await readFile('components/video/VideoPlayerView.bs', 'utf8');
const offsetLoad = await readFile('components/ItemGrid/LoadVideoContentTask.bs', 'utf8');
const offsetPlaystate = await readFile('components/PlaystateTask.bs', 'utf8');
assert.match(offsetPicker, /if m\.top\.showOffset[^]*?offset\.action = "offset"/, 'The audio picker offers Offset when asked to');
assert.match(offsetPicker, /if selectedItem\.action = "offset"\s+m\.top\.offsetRequested = true\s+trackDialog\.CloseOnPick\(\)/, 'and picking it asks for the panel');
assert.match(offsetViews, /m\.audioSelector\.showOffset = m\.view\.audioOffsetEligible = true/, 'Offset shows only on a title that can take the moved stream');
assert.match(offsetViews, /sub onAudioOffsetRequested\(\)[^]*?m\.view\.findNode\("osd"\)\.action = "showaudiosyncmenu"/, 'and opens the audio offset panel');
assert.match(offsetViews, /sub onAudioSelectorVisibleChanged\(\)[^]*?if m\.view\.findNode\("subtitleOffsetOverlay"\)\.visible then return/, 'which keeps focus as the picker closes');
assert.match(offsetPlayer, /if action = "showaudiosyncmenu"\s+handleShowAudioSyncAction\(\)/, 'The player opens the panel for the audio');
assert.match(offsetPlayer, /sub onSubtitleOffsetChanged\(\)\s+if m\.offsetTarget = "audio"\s+m\.audioOffsetTimer\.control = "stop"\s+m\.audioOffsetTimer\.control = "start"\s+return/, 'Stepping the audio offset leaves the subtitles alone and waits for the viewer to stop');
assert.match(offsetPlayer, /sub onAudioOffsetSettled\(\)[^]*?if m\.subtitleOffsetOverlay\.stepping\s+m\.audioOffsetTimer\.control = "start"\s+return\s+end if\s+applyAudioOffset\(m\.subtitleOffsetOverlay\.offset\)/, 'and then puts it to use with the panel still up');
assert.match(await readFile('components/video/VideoPlayerView.xml', 'utf8'), /<Timer id="audioOffsetTimer" duration="0\.35" repeat="false" \/>/, 'after the same 350 ms pause as the other offsets');
assert.match(offsetPlayer, /m\.subtitleOffsetOverlay\.docked = true\s+m\.subtitleOffsetOverlay\.step = AUDIO_OFFSET_STEP_MS\s+m\.subtitleOffsetOverlay\.limit = AUDIO_OFFSET_LIMIT_MS/, 'The audio panel docks along the bottom with its own step and limit');
assert.match(offsetPlayer, /if m\.subtitleOffsetOverlay\.visible then m\.subtitleOffsetOverlay\.setFocus\(true\)/, 'A reload with the panel up leaves it the remote');
assert.match(await readFile('components/video/SubtitleOffsetOverlay.bs', 'utf8'), /if not m\.top\.visible\s+stopRepeat\(\)[^]*?if m\.top\.isInFocusChain\(\) then m\.top\.setFocus\(false\)/, 'and a hidden panel lets go of it');
assert.match(offsetPlayer, /sub onSubtitleOffsetClosed\(\)[^]*?if applyAudioOffset\(m\.subtitleOffsetOverlay\.offset\) then return/, 'Closing the panel puts the audio offset to use');
assert.match(offsetPlayer, /function applyAudioOffset\([^]*?set_setting\(AUDIO_OFFSET_SETTING[^]*?if m\.top\.position > 0 then from = mediaPosition\(\)\s+m\.audioOffsetReload = m\.subtitleOffsetOverlay\.visible\s+m\.requestedAudioOffsetMs = offsetMs[^]*?reloadFrom\(from, from <= 0, true\)/, 'by saving it for the device and loading again from where play is');
assert.match(offsetPlayer, /movedJobId = videoContent\[0\]\.audioOffsetJobId \?\? ""[^]*?m\.audioOffsetJobId = movedJobId/, 'The player keeps the moved stream\'s id');
assert.match(offsetPlayer, /"PositionTicks": int\(reportedPosition\(\)\) \* 10000000&/, 'and reports where play is in the title');
assert.match(offsetPlayer, /sendPlaystate\(state, params, state = "stop" and isValidAndNotEmpty\(params\.LiveStreamId\)\)\s+if state = "stop" then releaseAudioOffset\(movedJobId\)/, 'A stop lets the moved stream go after its report');
assert.match(offsetPlayer, /sub releaseAudioOffset\(jobId as string\)\s+if jobId = "" then return\s+sendPlaystate\("releaseAudioOffset", \{ AudioOffsetJobId: jobId \}, true\)/, 'on a task of its own, so the report isn\'t held up');
assert.match(offsetLoad, /if playsWithAudioOffset\(video, meta, mediaSourceId, audio_stream_idx, serverData\) then return\s+' Direct play video/, 'A load tries the moved stream before direct play');
assert.match(offsetLoad, /video\.timelineOffset = streamStart[^]*?video\.content\.PlayStart = audioOffset\.PlayStart\(video\.content\.PlayStart, streamStart\)/, 'and plays it on the title\'s clock from where the viewer was');
assert.match(offsetLoad, /shiftSubtitlesToStream\(video, streamStartTicks&\)/, 'with its subtitles moved to the stream\'s start');
assert.match(offsetPlayer, /if not m\.audioOffsetReload then hidesyncmenuAction\(\)/, 'and the reload it starts doesn\'t close it');
assert.match(offsetPlayer, /if offsetMs = m\.requestedAudioOffsetMs or not m\.top\.audioOffsetEligible then return false/, 'A change is weighed against the latest load asked for, and only on a title that can take it');
assert.match(offsetPlayer, /m\.offsetTarget = "audio"\s+m\.subtitleOffsetOverlay\.offset = audioOffset\.FromStored\(get_setting\(AUDIO_OFFSET_SETTING\)\)\s+m\.audioOffsetTimer\.control = "stop"/, 'Opening the panel leaves the subtitles alone and doesn\'t count as a change');
assert.match(offsetPlayer, /sub hidesyncmenuAction\(\)[^]*?if m\.offsetTarget = "audio"\s+m\.audioOffsetTimer\.control = "stop"/, 'A panel closed by something else drops its waiting change');
assert.match(offsetPlayer, /if \(m\.isTranscoded \?\? true\) or m\.audioOffsetJobId <> "" then return/, 'The moved stream keeps the one track it was made with');
assert.match(offsetPlayer, /if not m\.isTranscoded and m\.audioOffsetJobId = "" and audioSwitchesInPlace/, 'A track change on the moved stream loads it again');
assert.match(offsetLoad, /if \(m\.top\.playbackMethod \?\? ""\) <> "" then return false/, 'A retry steps down instead of asking for the moved stream again');
assert.match(offsetLoad, /releaseAbandonedLiveStream\(loaded\)[^]*?moonfinPlugin\.StopAudioOffset\(chainLookupReturn\(loaded, "audioOffsetJobId", ""\)\)/, 'An abandoned load stops the moved stream it started');
assert.match(offsetPlayer, /sub stopHeldStart\(\)[^]*?restoreCaptionMode\(\)[^]*?releaseAudioOffset\(m\.audioOffsetJobId\)[^]*?m\.suppressStopReport = true/, 'A player closed while the start delay holds the moved stream lets it go');
assert.match(offsetPlaystate, /status = "releaseAudioOffset"[^]*?moonfinPlugin\.StopAudioOffset\(requestParams\?\.AudioOffsetJobId \?\? ""\)\s+return/, 'without reporting a stop to the server');
for (const leaving of ['playQueueItem', 'leaveForGroupItem']) {
    assert.match(offsetPlayer.match(new RegExp(`sub ${leaving}\\([^]*?end sub`))[0], /control = VideoControl\.STOP\s+letGoControlLane\(\)\s+releaseAudioOffset\(m\.audioOffsetJobId\)/, `${leaving} lets the moved stream go`);
}
assert.match(offsetPlayer, /reloadFrom\(from, from <= 0, true\)[^]*?if not keepStart then m\.global\.queueManager\.callFunc\("setTopStartingPoint"/, 'A change before the first frame keeps the resume point');
assert.match(offsetLoad, /syncPlayManager\.syncPlayActive[^]*?watchParty\.inRoom[^]*?audioOffset\.Eligible\([^\n]*, inGroup\)/, 'A group watching together plays without it');
assert.match(offsetLoad, /if m\.top\.abandoned then return false\s+startTicks& =/, 'A load set aside doesn\'t start a stream over its replacement\'s');
assert.match(offsetLoad, /playing without it"\)[^]*?video\.audioOffsetEligible = false\s+return false/, 'A title Moonbase refuses stops offering it');
assert.match(offsetPlayer, /inPlace = not \(m\.isTranscoded \?\? true\) and m\.audioOffsetJobId = "" and audioSwitchesInPlace\(chosen\)/, 'The Kids player reloads the moved stream for another language');
assert.match(offsetPlayer, /m\.LoadMetaDataTask\.exactStart = not keepStart and \(exact or m\.audioOffsetJobId <> "" or m\.requestedAudioOffsetMs <> 0\)\s+stopForReload\(\)/, 'A change of offset goes on from the very spot');
assert.match(offsetPlayer, /exactStart: previous\.exactStart/, 'even when it takes the place of a load on its way');
assert.match(offsetPlayer, /m\.LoadMetaDataTask\.content = \[\]\s+m\.LoadMetaDataTask\.exactStart = false/, 'and only that load does');
assert.match(offsetLoad, /if playStartSec > 0 and not m\.top\.exactStart\s+resumeRewindSec/, 'without Resume Rewind stepping it back');
assert.match(offsetPlayer, /if movedJobId = ""\s+'[^\n]*\s+releaseAudioOffset\(m\.audioOffsetJobId\)\s+else\s+'[^\n]*\s+m\.hasPlayed = false\s+end if\s+m\.audioOffsetJobId = movedJobId/, 'A moved stream that never plays steps down, and one nothing replaces is let go');
assert.match(offsetPlayer, /if not m\.hasPlayed then movedJobId = m\.replacedAudioOffsetJobId/, 'A late stop lets go of the old stream, not the new one');
assert.match(offsetLoad, /if not audioOffset\.CarriesSubtitle\(picked\)\s+video\.audioOffsetHeldBack = true\s+return false[^]*?video\.audioOffsetEligible = true/, 'A subtitle the moved stream can\'t show plays the title as usual');
assert.match(offsetLoad, /if subtitle\.IsEmbeddedNative = true then subtitle\.NeedsReload = true/, 'and picking one during it loads the title again');
assert.match(offsetLoad, /moonfinPlugin\.IsAudioOffsetAvailable\(\), audioOffset\.OnAnotherServer\(serverData, activeServerContext\(\)\)/, 'Offset needs a Moonbase that has it, on the signed-in server');
const offsetApi = await readFile('source/api/MoonfinPlugin.bs', 'utf8');
assert.match(offsetApi, /audioOffsetSupported: result\.audioOffsetSupported \?\? false/, 'Ping keeps whether Moonbase can move the audio, false on older plugins');
assert.match(offsetApi, /function IsAudioOffsetAvailable\(\) as boolean\s+if not moonfinPlugin\.IsEnabled\(\) then return false/, 'and turning the plugin off turns it off');
assert.match(offsetApi, /body = \{ "ItemId": itemId, "OffsetMs": offsetMs, "StartTimeTicks": startTicks \}[^]*?body\["MediaSourceId"\][^]*?body\["AudioStreamIndex"\]/, 'Moonbase gets the keys in their own case');
assert.match(offsetApi, /not isValidAndNotEmpty\(result\.LookupCI\("JobId"\)\) or not isValid\(result\.LookupCI\("StartTimeTicks"\)\) then return invalid/, 'and an answer without an id or a start is refused');
assert.match(offsetPlayer, /function streamHolds\([^]*?if m\.audioOffsetJobId <> "" and not audioOffset\.HasMade\(local, [^\n]*\) then return false\s+return local >= 0/, 'A seek further than Moonbase has got starts a new stream there');
assert.match(offsetPlayer, /sub retryPlaybackFromServer\([^]*?exactStart = m\.audioOffsetJobId <> ""\s+end if[^]*?m\.reloadStop = true\s+m\.replacedAudioOffsetJobId = m\.audioOffsetJobId\s+m\.top\.control = VideoControl\.STOP/, 'A retry marks the moved stream it replaces and goes on from the same spot');
assert.match(offsetLoad, /function playsWithAudioOffset\([^]*?if m\.top\.isIntro then return false[^]*?audioOffsetEligible = true/, 'A pre-roll plays without the offset, since a change would load the title in its place');
assert.equal(offsetPlayer.match(/m\.pendingSeek = target\s+m\.pendingSeekMade = false/g).length, 2, 'Each press starts out as a seek not made yet');
assert.equal(offsetPlayer.match(/seekMedia\(target\)\s+m\.pendingSeekMade = true/g).length, 2, 'until the player goes there');
assert.match(offsetPlayer, /sub onSeekSettled\([^]*?if not syncPlaySeek\(m\.pendingSeek\) and not m\.pendingSeekMade then seekMedia\(m\.pendingSeek\)/, 'and one still not made when the presses settle is made then');
assert.match(offsetLoad, /if not audioOffset\.CarriesSubtitle\(picked\)\s+video\.audioOffsetHeldBack = true\s+return false/, 'The load says when only the subtitle keeps the offset off');
assert.match(offsetPlayer, /if switchWithoutRefresh and not audioOffsetReturns\(\) then return\s+reloadWithSubtitle/, 'and the title loads again with the offset once that subtitle makes way');
assert.match(offsetPlayer, /sub settleHeldScrub\([^]*?landHeldScrub\(m\.scrubHold\.target\)\s+m\.pauseOnLanding = m\.loadInFlight/, 'A paused scrub that loads the item again remembers the pause');
assert.match(offsetPlayer, /if m\.pauseOnLanding and isStringEqual\(m\.top\.state, MediaPlaybackState\.PLAYING\)\s+m\.pauseOnLanding = false\s+m\.top\.control = VideoControl\.PAUSE/, 'and pauses once it is up');
assert.match(offsetPlayer, /sub playOn\(\)\s+m\.pauseOnLanding = false\s+if m\.loadInFlight and not isValid\(m\.liveChannel\) then return\s+m\.top\.control = VideoControl\.RESUME/, 'unless the viewer plays on first');
const offsetPanel = await readFile('components/video/SubtitleOffsetOverlay.bs', 'utf8');
assert.match(offsetPanel, /sub startRepeat\(\)[^]*?m\.top\.stepping = true[^]*?sub stopRepeat\(\)\s+m\.top\.stepping = false/, 'The panel says while a held OK keeps stepping');
assert.match(offsetPanel, /observeField\("focusedChild", "onFocusMoved"\)[^]*?sub onFocusMoved\(\)\s+if not m\.top\.isInFocusChain\(\) then stopRepeat\(\)/, 'and stops when something else takes the remote');
process.stdout.write('PASS: audio offset wiring (64 checks)\n');

// The watchlist pages by Seerr's titles alone, however many library titles lead it on Silo, and names its shows
const favoritesTask = await readFile('components/favorites/LoadFavoritesTask.bs', 'utf8');
const watchlistPage = favoritesTask.match(/function watchlistPage\([^]*?end function/)[0];
assert.match(watchlistPage, /fetched: 0, lastPage: true \}/, 'Library titles don\'t count toward the next watchlist page');
assert.match(watchlistPage, /result\.fetched = answer\.results\.count\(\)/, 'Only Seerr\'s titles do');
assert.match(watchlistPage, /if isValid\(answer\.totalPages\) then result\.lastPage = page >= answer\.totalPages/, 'A page knows whether another follows');
assert.match(favoritesTask, /function loadedThrough\([^]*?if page\.lastPage and startIndex \+ page\.fetched < page\.total then return page\.total - startIndex/, 'and the last one makes the tab whole, so page 1 and the library\'s titles aren\'t asked for again');
assert.match(favoritesTask, /fetched\.watchlist = loadedThrough\(page, 0\)/);
assert.match(favoritesTask, /\{ watchlist: loadedThrough\(page, startIndex\) \}/);
assert.match(watchlistPage, /if isSiloServer\(\)\s+for each node in siloWatchlistNodes\(\)\s+if page = 1 then nodes\.push\(node\)/, 'Every page leaves out what the library already shows, though only the first shows it');
assert.match(await readFile('components/favorites/FavoritesScreen.bs', 'utf8'), /if pageFetched = 0 then m\.counts\[tabKey\] = m\.fetchedByTab\[tabKey\]/, 'An empty tab page ends paging');
assert.match(favoritesTask.match(/function watchlistNode\([^]*?end function/)[0], /if title = "" then title = toString\(item\.LookupCI\("name"\) \?\? ""\)/, 'A show on the watchlist takes its name when its title comes back empty');
process.stdout.write('PASS: Favorites watchlist paging and names (5 checks)\n');

const { ninePatchHd, readPng, smallestPng } = await import('../scripts/ninePatchHd.mjs');
const stretchRuns = (png, across) => {
    let runs = 0;
    const length = across ? png.width : png.height;
    for (let i = 1, inside = false; i < length - 1; i++) {
        const at = (across ? i : i * png.width) * 4;
        const marked = png.rgba[at + 3] > 127 && png.rgba[at] < 64;
        if (marked && !inside) runs++;
        inside = marked;
    }
    return runs;
};
for await (const file of glob('images/**/*.9.png')) {
    const art = await readFile(file);
    const source = readPng(art);
    const hd = readPng(ninePatchHd(art));
    const smaller = smallestPng(art);
    assert.ok(smaller.length <= art.length && Buffer.compare(Buffer.from(readPng(smaller).rgba), Buffer.from(source.rgba)) === 0, `${file} ships as the same pixels in no more bytes`);
    assert.ok(Math.abs(hd.width - 2 - (source.width - 2) * 2 / 3) <= 2 && Math.abs(hd.height - 2 - (source.height - 2) * 2 / 3) <= 2, `${file} shrinks to two thirds for a 720p UI`);
    assert.equal(stretchRuns(hd, true), stretchRuns(source, true), `${file} keeps its stretch columns`);
    assert.equal(stretchRuns(hd, false), stretchRuns(source, false), `${file} keeps its stretch rows`);
}
const hdPill = readPng(ninePatchHd(await readFile('images/pill/fill26.9.png')));
assert.equal(hdPill.width, 37, 'A pill cut for 53 is cut again for 35');
assert.equal(hdPill.rgba[18 * 4 + 3], 255, 'with its one stretch column still in the middle');
assert.equal(hdPill.rgba[(18 * hdPill.width + 18) * 4 + 3], 255, 'and solid there');
assert.equal(hdPill.rgba[(hdPill.width + 1) * 4 + 3], 0, 'and clear in its corner');
for (let radius = 16; radius <= 40; radius++) {
    await access(`images/pill/fill${radius}.9.png`);
    await access(`images/pill/ring${radius}.9.png`);
}
assert.match(await readFile('source/utils/misc.bs', 'utf8'), /function pillUri\([^]*?if radius < 16 then radius = 16\s+if radius > 40 then radius = 40/, 'pillUri only names pills that ship');
process.stdout.write('PASS: 720p 9-patches and pill art\n');
