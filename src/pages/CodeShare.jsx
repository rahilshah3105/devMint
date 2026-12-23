import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import Editor from '@monaco-editor/react';
import { defineDevMintThemes, getDevMintMonacoTheme } from '../utils/monacoTheme';
import {
  Share2,
  Copy,
  Check,
  Plus,
  X,
  RefreshCw,
  Send,
  Info,
  FileText,
  Download,
  Upload,
  Image as ImageIcon,
  Clock,
  ShieldOff,
  AlertTriangle
} from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { LANGUAGES } from '../utils/constants';
import CustomSelect from '../components/CustomSelect';
import ResourceLinks from '../components/ResourceLinks';
import { MintMenu } from '../mint-ui';
import './ToolPage.css';
import './CodeShare.css';

const WORKSPACE_KEY = 'devmint-codeshare-workspace';
const ROOM_CACHE_PREFIX = 'devmint-share-room:';
const MAX_HASH_CHARS = 64000;

function readCachedRoom(id) {
  if (!id) return null;
  try {
    const raw = localStorage.getItem(`${ROOM_CACHE_PREFIX}${id}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.expiresAt && Date.now() > Number(parsed.expiresAt)) {
      localStorage.removeItem(`${ROOM_CACHE_PREFIX}${id}`);
      return 'expired';
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedRoom(id, record) {
  if (!id || !record) return;
  try {
    localStorage.setItem(`${ROOM_CACHE_PREFIX}${id}`, JSON.stringify(record));
  } catch {
    // ignore quota errors
  }
}

function removeCachedRoom(id) {
  if (!id) return;
  try {
    localStorage.removeItem(`${ROOM_CACHE_PREFIX}${id}`);
  } catch {
    // ignore
  }
}

function bytesToBase64Url(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function gzipEncodePayload(obj) {
  const json = JSON.stringify(obj);
  if (typeof CompressionStream !== 'undefined') {
    const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
    const buffer = await new Response(stream).arrayBuffer();
    return `#z=${bytesToBase64Url(new Uint8Array(buffer))}`;
  }
  const encoded = btoa(unescape(encodeURIComponent(json)));
  return `#s=${encoded}`;
}

async function decodeShareHashString(hashStr) {
  if (!hashStr) return null;
  const zMatch = hashStr.match(/#z=([^&]+)/);
  if (zMatch && typeof DecompressionStream !== 'undefined') {
    const bytes = base64UrlToBytes(zMatch[1]);
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    const text = await new Response(stream).text();
    return JSON.parse(text);
  }
  const sMatch = hashStr.match(/#s=([^&]+)/);
  if (sMatch) {
    return JSON.parse(decodeURIComponent(escape(atob(sMatch[1]))));
  }
  return null;
}

// Read the saved local workspace once per component mount. Restoring in a
// lazy initializer (instead of an effect) avoids the save effect racing the
// load and overwriting the stored workspace with defaults on first render.
function readSavedWorkspace() {
  try {
    const raw = localStorage.getItem(WORKSPACE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.tabs) || parsed.tabs.length === 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

export default function CodeShare() {
  const savedWorkspace = readSavedWorkspace();
  const { theme } = useTheme();
  const params = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const rawSharePath = params['*'] || '';
  const shareQueryId = new URLSearchParams(location.search).get('share');
  const roomIdFromPath = params.id || (rawSharePath ? rawSharePath.split('/').filter(Boolean)[0] : null) || shareQueryId;

  // State Management
  const [tabs, setTabs] = useState(() => {
    if (savedWorkspace) return savedWorkspace.tabs;
    const params = new URLSearchParams(window.location.search);
    const langParam = params.get('lang');
    if (langParam) {
      const found = LANGUAGES.find(l => l.id === langParam.toLowerCase());
      if (found) {
        const extMap = {
          python: 'py', javascript: 'js', typescript: 'ts', java: 'java', cpp: 'cpp', c: 'c',
          csharp: 'cs', go: 'go', rust: 'rs', php: 'php', ruby: 'rb', sql: 'sql', html: 'html',
          css: 'css', json: 'json', yaml: 'yml', markdown: 'md', xml: 'xml', shell: 'sh'
        };
        const ext = extMap[found.id] || 'txt';
        return [
          { id: '1', name: `Notes.${ext}`, content: `// Write or paste your ${found.name} code here...\n`, language: found.id }
        ];
      }
    }
    return [
      { id: '1', name: 'Notes.txt', content: '// Write or paste anything here...\n', language: 'plaintext' }
    ];
  });
  const [activeTabId, setActiveTabId] = useState(() => savedWorkspace?.activeTabId || '1');
  const [roomId, setRoomId] = useState(null);
  const [syncStatus, setSyncStatus] = useState('local'); // 'local' | 'syncing' | 'synced' | 'error'
  const [copied, setCopied] = useState(false);
  const [editorCopied, setEditorCopied] = useState(false);
  const [hasUncopiedChanges, setHasUncopiedChanges] = useState(false);
  const [toast, setToast] = useState(null);
  const [toastHiding, setToastHiding] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [images, setImages] = useState(() => (Array.isArray(savedWorkspace?.images) ? savedWorkspace.images : []));
  const [isDraggingImage, setIsDraggingImage] = useState(false);
  const [expiresIn, setExpiresIn] = useState(() => savedWorkspace?.expiresIn || 'infinite');
  const [expiresAt, setExpiresAt] = useState(null);
  const [roomError, setRoomError] = useState(null);
  const [shareLimitCount, setShareLimitCount] = useState(0); // 0 = all files
  const [selectedTabIds, setSelectedTabIds] = useState(null); // null = all
  const [selectedImageIds, setSelectedImageIds] = useState(null); // null = all
  const [sharePanelOpen, setSharePanelOpen] = useState(false);
  const fileInputRef = useRef(null);
  const imageInputRef = useRef(null);

  // Refs for polling & sync locks
  const lastEditTimeRef = useRef(0);
  const justCreatedRoomRef = useRef(null);
  const toastTimeoutRef = useRef(null);
  const toastHidingTimeoutRef = useRef(null);
  const saveTimeoutRef = useRef(null);
  const tabsRef = useRef(tabs);
  const activeTabIdRef = useRef(activeTabId);
  const imagesRef = useRef(images);
  const expiresInRef = useRef(expiresIn);

  // Maintain refs of state for the polling timer to prevent resetting interval
  useEffect(() => {
    tabsRef.current = tabs;
    activeTabIdRef.current = activeTabId;
    imagesRef.current = images;
    expiresInRef.current = expiresIn;
  }, [tabs, activeTabId, images, expiresIn]);

  // Persist the workspace locally so a reload keeps the user's tabs/images until deleted.
  useEffect(() => {
    if (roomId) return;
    try {
      localStorage.setItem(WORKSPACE_KEY, JSON.stringify({ tabs, activeTabId, images, expiresIn }));
    } catch (err) {
      console.warn('Failed to save workspace:', err);
    }
  }, [tabs, activeTabId, images, expiresIn, roomId]);

  // Toast notifier helper with smooth entry and exit animation
  const showToast = (message) => {
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    if (toastHidingTimeoutRef.current) clearTimeout(toastHidingTimeoutRef.current);

    setToast(message);
    setToastHiding(false);

    toastTimeoutRef.current = setTimeout(() => {
      setToastHiding(true);
      toastHidingTimeoutRef.current = setTimeout(() => {
        setToast(null);
        setToastHiding(false);
      }, 300); // Wait for exit animation
    }, 4700); // 5 seconds total duration (4.7s visible + 0.3s fading)
  };

  // Helper to generate 6-character room IDs
  const generateRoomId = () => {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let result = '';
    for (let i = 0; i < 6; i++) {
      result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return result;
  };

  // Helper to restore shared workspace from portable #z= or #s= hash
  const restoreFromHash = useCallback(async (id) => {
    if (!window.location.hash) return false;
    try {
      const decoded = await decodeShareHashString(window.location.hash);
      if (!decoded) return false;
      if (decoded.expiresAt && Date.now() > Number(decoded.expiresAt)) {
        removeCachedRoom(id);
        setRoomError('expired');
        setSyncStatus('error');
        return 'expired';
      }
      if (Array.isArray(decoded.tabs) && decoded.tabs.length > 0) {
        setTabs(decoded.tabs);
        setActiveTabId(decoded.activeTabId || decoded.tabs[0].id);
      }
      if (Array.isArray(decoded.images)) setImages(decoded.images);
      if (decoded.expiresIn) setExpiresIn(decoded.expiresIn);
      if (decoded.expiresAt) setExpiresAt(decoded.expiresAt);
      writeCachedRoom(id, decoded);
      setRoomError(null);
      setSyncStatus('synced');
      // Re-seed the serverless room so live sync resumes after a Vercel deploy/cold start
      fetch('/api/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id,
          expiresIn: decoded.expiresIn || 'infinite',
          data: {
            tabs: decoded.tabs || [],
            activeTabId: decoded.activeTabId || decoded.tabs?.[0]?.id,
            images: decoded.images || [],
          },
        }),
      }).catch(() => {});
      return true;
    } catch {
      return false;
    }
  }, []);

  // Load shared room from server, portable #z=/#s= hash, or local room cache
  const loadRoom = useCallback(async (id) => {
    setIsLoading(true);
    setRoomError(null);
    try {
      const res = await fetch(`/api/share?id=${encodeURIComponent(id)}`);
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = await res.json();
        if (Array.isArray(data.tabs) && data.tabs.length > 0) {
          setTabs(data.tabs);
          setActiveTabId(data.activeTabId || data.tabs[0].id);
        }
        if (Array.isArray(data.images)) {
          setImages(data.images);
        }
        setExpiresIn(data.expiresIn || 'infinite');
        setExpiresAt(data.expiresAt || null);
        writeCachedRoom(id, data);
        setSyncStatus('synced');
        return;
      }

      const restored = await restoreFromHash(id);
      if (restored === true) {
        showToast('Restored shared workspace!');
        return;
      }
      if (restored === 'expired') return;

      const cached = readCachedRoom(id);
      if (cached === 'expired') {
        setRoomError('expired');
        setSyncStatus('error');
        return;
      }
      if (cached && Array.isArray(cached.tabs) && cached.tabs.length > 0) {
        setTabs(cached.tabs);
        setActiveTabId(cached.activeTabId || cached.tabs[0].id);
        if (Array.isArray(cached.images)) setImages(cached.images);
        if (cached.expiresIn) setExpiresIn(cached.expiresIn);
        if (cached.expiresAt) setExpiresAt(cached.expiresAt);
        setSyncStatus('synced');
        fetch('/api/share', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id,
            expiresIn: cached.expiresIn || 'infinite',
            data: {
              tabs: cached.tabs,
              activeTabId: cached.activeTabId || cached.tabs[0].id,
              images: cached.images || [],
            },
          }),
        }).catch(() => {});
        showToast('Restored workspace from your saved cache!');
        return;
      }

      setRoomError(res.status === 410 ? 'expired' : 'not_found');
      setSyncStatus('error');
    } catch {
      const restored = await restoreFromHash(id);
      if (restored === true) {
        showToast('Restored shared workspace!');
      } else if (restored !== 'expired') {
        const cached = readCachedRoom(id);
        if (cached && cached !== 'expired' && Array.isArray(cached.tabs)) {
          setTabs(cached.tabs);
          setActiveTabId(cached.activeTabId || cached.tabs[0].id);
          if (Array.isArray(cached.images)) setImages(cached.images);
          setSyncStatus('synced');
          showToast('Restored workspace from local cache!');
        } else {
          setSyncStatus('error');
          setRoomError('network');
          showToast('Failed to connect to share database.');
        }
      }
    } finally {
      setIsLoading(false);
    }
  }, [restoreFromHash]);

  // Trigger loads on parameter changes. When there is no room in the URL we
  // keep the workspace restored from localStorage instead of wiping it.
  useEffect(() => {
    if (roomIdFromPath) {
      setRoomId(roomIdFromPath);
      if (justCreatedRoomRef.current === roomIdFromPath) {
        justCreatedRoomRef.current = null;
      } else {
        loadRoom(roomIdFromPath);
      }
    } else {
      setRoomId(null);
      setSyncStatus('local');
    }
    // Cleanup any lingering timers
    return () => {
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
      if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
      if (toastHidingTimeoutRef.current) clearTimeout(toastHidingTimeoutRef.current);
    };
  }, [roomIdFromPath, loadRoom]);

  // Polling Effect (Runs only in active shared room)
  useEffect(() => {
    if (!roomId || roomError) return;

    const pollInterval = setInterval(async () => {
      // Lock sync if user is typing or edited recently (2s idle lock)
      if (Date.now() - lastEditTimeRef.current < 2000) {
        return;
      }

      try {
        const res = await fetch(`/api/share?id=${encodeURIComponent(roomId)}`);
        const contentType = res.headers.get('content-type') || '';
        if ((res.status === 404 || res.status === 410) && contentType.includes('application/json')) {
          setRoomError(res.status === 410 ? 'expired' : 'not_found');
          setSyncStatus('error');
          return;
        }
        if (res.ok && contentType.includes('application/json')) {
          const data = await res.json();
          let updated = false;
          if (data.tabs && data.tabs.length > 0) {
            const localSerialized = JSON.stringify(tabsRef.current);
            const remoteSerialized = JSON.stringify(data.tabs);
            if (localSerialized !== remoteSerialized) {
              setTabs(data.tabs);
              updated = true;
            }
            if (data.activeTabId && data.activeTabId !== activeTabIdRef.current) {
              setActiveTabId(data.activeTabId);
            }
          }
          if (Array.isArray(data.images)) {
            const localImg = JSON.stringify(imagesRef.current);
            const remoteImg = JSON.stringify(data.images);
            if (localImg !== remoteImg) {
              setImages(data.images);
              updated = true;
            }
          }
          if (data.expiresAt !== undefined) setExpiresAt(data.expiresAt);
          if (updated) {
            setHasUncopiedChanges(true);
            showToast('Collaborator updated the shared files!');
          }
          setSyncStatus('synced');
        }
      } catch (err) {
        console.warn('Sync poll connection error:', err);
      }
    }, 3000); // 3-second intervals

    return () => clearInterval(pollInterval);
  }, [roomId, roomError]);

  // Debounced autosave back to database
  const triggerSave = useCallback((currentTabs, currentActiveId, currentImages) => {
    if (!roomId || roomError) return;
    setSyncStatus('syncing');

    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);

    saveTimeoutRef.current = setTimeout(async () => {
      try {
        const res = await fetch('/api/share', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: roomId,
            expiresIn: expiresInRef.current,
            data: {
              tabs: currentTabs,
              activeTabId: currentActiveId,
              images: currentImages ?? imagesRef.current,
            }
          })
        });

        if (res.ok) {
          const json = await res.json();
          const nextExpiresAt = json.expiresAt !== undefined ? json.expiresAt : null;
          if (json.expiresAt !== undefined) setExpiresAt(json.expiresAt);
          const roomPayload = {
            tabs: currentTabs,
            activeTabId: currentActiveId,
            images: currentImages ?? imagesRef.current,
            expiresIn: expiresInRef.current,
            expiresAt: nextExpiresAt,
          };
          writeCachedRoom(roomId, roomPayload);
          const hashPart = await buildShareHashAsync(
            roomPayload.tabs,
            roomPayload.activeTabId,
            roomPayload.images,
            { expiresIn: roomPayload.expiresIn, expiresAt: nextExpiresAt }
          );
          if (hashPart) {
            window.history.replaceState(null, '', `/share/${roomId}${hashPart}`);
          }
          setSyncStatus('synced');
        } else {
          setSyncStatus('error');
        }
      } catch (err) {
        console.error('autosave error:', err);
        setSyncStatus('error');
      }
    }, 800); // 800ms debounce
  }, [roomId, roomError]);

  // Workspace Actions
  const addTab = () => {
    const newId = Math.random().toString(36).substring(2, 9);
    const newTab = { id: newId, name: `Untitled ${tabs.length + 1}`, content: '', language: 'plaintext' };
    const nextTabs = [...tabs, newTab];
    setTabs(nextTabs);
    setActiveTabId(newId);
    triggerSave(nextTabs, newId);
  };

  const deleteTab = (tabId, e) => {
    e.stopPropagation();
    if (tabs.length === 1) return;

    const nextTabs = tabs.filter(t => t.id !== tabId);
    setTabs(nextTabs);

    let nextActiveId = activeTabId;
    if (activeTabId === tabId) {
      nextActiveId = nextTabs[nextTabs.length - 1].id;
      setActiveTabId(nextActiveId);
    }
    triggerSave(nextTabs, nextActiveId);
  };

  const handleContentChange = (value) => {
    lastEditTimeRef.current = Date.now();
    const updatedTabs = tabs.map(t => t.id === activeTabId ? { ...t, content: value || '' } : t);
    setTabs(updatedTabs);
    triggerSave(updatedTabs, activeTabId);
  };

  const handleLanguageChange = (lang) => {
    lastEditTimeRef.current = Date.now();
    const updatedTabs = tabs.map(t => t.id === activeTabId ? { ...t, language: lang } : t);
    setTabs(updatedTabs);
    triggerSave(updatedTabs, activeTabId);
  };

  const handleRenameTab = (newName) => {
    lastEditTimeRef.current = Date.now();
    const updatedTabs = tabs.map(t => t.id === activeTabId ? { ...t, name: newName } : t);
    setTabs(updatedTabs);
    triggerSave(updatedTabs, activeTabId);
  };

  // Generation & Sharing Handlers
  const getSharedSubset = () => {
    let tabsToShare = selectedTabIds ? tabs.filter((t) => selectedTabIds.includes(t.id)) : tabs;
    let imagesToShare = selectedImageIds ? images.filter((i) => selectedImageIds.includes(i.id)) : images;
    if (shareLimitCount > 0) {
      tabsToShare = tabsToShare.slice(0, shareLimitCount);
      const remaining = Math.max(0, shareLimitCount - tabsToShare.length);
      imagesToShare = imagesToShare.slice(0, remaining);
    }
    if (!tabsToShare.length) tabsToShare = [tabs[0]];
    return {
      tabsToShare,
      imagesToShare,
      activeId: tabsToShare.some((t) => t.id === activeTabId) ? activeTabId : tabsToShare[0].id,
    };
  };

  const copyTextReliably = (text) => {
    let copiedOk = false;
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      copiedOk = document.execCommand('copy');
      document.body.removeChild(ta);
    } catch {
      // fallback to async clipboard API below
    }
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
      copiedOk = true;
    }
    return copiedOk;
  };

  const buildShareHash = (tabsToShare, activeId, imagesToShare, expiryInfo = {}) => {
    try {
      const full = btoa(unescape(encodeURIComponent(JSON.stringify({
        tabs: tabsToShare,
        activeTabId: activeId,
        images: imagesToShare,
        ...expiryInfo,
      }))));
      if (full.length <= MAX_HASH_CHARS) return `#s=${full}`;
      const tabsOnly = btoa(unescape(encodeURIComponent(JSON.stringify({
        tabs: tabsToShare,
        activeTabId: activeId,
        images: [],
        ...expiryInfo,
      }))));
      if (tabsOnly.length <= MAX_HASH_CHARS) return `#s=${tabsOnly}`;
    } catch {
      // ignore encoding errors
    }
    return '';
  };

  const buildShareHashAsync = async (tabsToShare, activeId, imagesToShare, expiryInfo = {}) => {
    try {
      const full = await gzipEncodePayload({
        tabs: tabsToShare,
        activeTabId: activeId,
        images: imagesToShare,
        ...expiryInfo,
      });
      if (full.length <= MAX_HASH_CHARS) return full;
      const tabsOnly = await gzipEncodePayload({
        tabs: tabsToShare,
        activeTabId: activeId,
        images: [],
        ...expiryInfo,
      });
      if (tabsOnly.length <= MAX_HASH_CHARS) return tabsOnly;
    } catch {
      // fallback to uncompressed
    }
    return buildShareHash(tabsToShare, activeId, imagesToShare, expiryInfo);
  };

  const createShareLink = async () => {
    if (roomId && !roomError) {
      copyLinkToClipboard();
      return;
    }

    setSyncStatus('syncing');
    const newId = generateRoomId();
    const { tabsToShare, imagesToShare, activeId } = getSharedSubset();
    const expiryMsMap = { '1h': 3600e3, '24h': 86400e3, '7d': 7 * 86400e3, '30d': 30 * 86400e3, infinite: 0 };
    const ttlMs = expiryMsMap[expiresIn] || 0;
    const predictedExpiresAt = ttlMs > 0 ? Date.now() + ttlMs : null;
    const syncHashPart = buildShareHash(tabsToShare, activeId, imagesToShare, {
      expiresIn,
      expiresAt: predictedExpiresAt,
    });
    const shareUrlImmediate = `${window.location.origin}/share/${newId}${syncHashPart}`;

    // Copy synchronously on user click before async fetch so browser never blocks clipboard access
    copyTextReliably(shareUrlImmediate);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);

    const compressedHashPart = await buildShareHashAsync(tabsToShare, activeId, imagesToShare, {
      expiresIn,
      expiresAt: predictedExpiresAt,
    });
    const hashPart = compressedHashPart || syncHashPart;
    if (hashPart && hashPart !== syncHashPart) {
      copyTextReliably(`${window.location.origin}/share/${newId}${hashPart}`);
    }

    const roomPayload = {
      tabs: tabsToShare,
      activeTabId: activeId,
      images: imagesToShare,
      expiresIn,
      expiresAt: predictedExpiresAt,
    };
    writeCachedRoom(newId, roomPayload);

    try {
      const res = await fetch('/api/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: newId,
          expiresIn,
          data: { tabs: tabsToShare, activeTabId: activeId, images: imagesToShare }
        })
      });

      if (res.ok) {
        const json = await res.json();
        justCreatedRoomRef.current = newId;
        setRoomId(newId);
        setRoomError(null);
        setExpiresAt(json.expiresAt || predictedExpiresAt || null);
        setSyncStatus('synced');
        setSharePanelOpen(false);
        navigate(`/share/${newId}${hashPart}`, { replace: true });
        showToast(`Shared ${tabsToShare.length + imagesToShare.length} file(s)! Link copied.`);
      } else if (hashPart) {
        justCreatedRoomRef.current = newId;
        setRoomId(newId);
        setRoomError(null);
        setExpiresAt(predictedExpiresAt);
        setSyncStatus('synced');
        setSharePanelOpen(false);
        navigate(`/share/${newId}${hashPart}`, { replace: true });
        showToast(`Shared ${tabsToShare.length + imagesToShare.length} file(s)! Portable link copied.`);
      } else {
        setSyncStatus('error');
        showToast('Failed to create shared link. Please try again.');
      }
    } catch (err) {
      console.error('createShareLink error:', err);
      if (hashPart) {
        justCreatedRoomRef.current = newId;
        setRoomId(newId);
        setRoomError(null);
        setExpiresAt(predictedExpiresAt);
        setSyncStatus('synced');
        setSharePanelOpen(false);
        navigate(`/share/${newId}${hashPart}`, { replace: true });
        showToast(`Shared ${tabsToShare.length + imagesToShare.length} file(s)! Portable link copied.`);
      } else {
        setSyncStatus('error');
        showToast('Error connecting to sharing endpoint.');
      }
    }
  };

  const stopSharing = async () => {
    if (!roomId) return;
    try {
      await fetch(`/api/share?id=${encodeURIComponent(roomId)}`, { method: 'DELETE' });
    } catch {
      // ignore network error while clearing local share state
    }
    removeCachedRoom(roomId);
    setRoomId(null);
    setRoomError(null);
    setExpiresAt(null);
    setSyncStatus('local');
    navigate('/share', { replace: true });
    showToast('Sharing stopped. Your local files remain saved.');
  };

  const copyPortableSnapshot = () => {
    const { tabsToShare, imagesToShare, activeId } = getSharedSubset();
    const payload = { tabs: tabsToShare, activeTabId: activeId, images: imagesToShare.slice(0, 2) };
    const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
    const id = roomId || generateRoomId();
    const url = `${window.location.origin}/share/${id}#s=${encoded}`;
    navigator.clipboard.writeText(url);
    showToast('Portable snapshot link copied (works even offline/serverless)!');
  };

  const downloadAllFiles = () => {
    tabs.forEach((tab, idx) => {
      setTimeout(() => {
        const blob = new Blob([tab.content || ''], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = tab.name || `file-${idx + 1}.txt`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
      }, idx * 120);
    });
    images.forEach((img, idx) => {
      setTimeout(() => downloadImage(img), (tabs.length + idx) * 120);
    });
    showToast(`Downloading ${tabs.length + images.length} file(s)...`);
  };

  const copyLinkToClipboard = (idToUse) => {
    const id = idToUse || roomId;
    if (!id) return;
    const { tabsToShare, imagesToShare, activeId } = getSharedSubset();
    const existingHash = window.location.hash;
    const hashPart = (existingHash.startsWith('#z=') || existingHash.startsWith('#s='))
      ? existingHash
      : buildShareHash(tabsToShare, activeId, imagesToShare, { expiresIn, expiresAt });
    const url = `${window.location.origin}/share/${id}${hashPart}`;
    copyTextReliably(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    showToast('Workspace URL copied to clipboard!');
  };

  const copyActiveTabContent = () => {
    const activeTab = tabs.find(t => t.id === activeTabId) || tabs[0];
    if (!activeTab) return;
    navigator.clipboard.writeText(activeTab.content || '');
    setEditorCopied(true);
    setHasUncopiedChanges(false);
    setTimeout(() => setEditorCopied(false), 2000);
    showToast('Active tab content copied to clipboard!');
  };

  const downloadActiveTab = () => {
    const activeTab = tabs.find(t => t.id === activeTabId) || tabs[0];
    if (!activeTab) return;
    const blob = new Blob([activeTab.content || ''], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = activeTab.name || 'code.txt';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('File downloaded.');
  };

  const uploadCodeFile = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'txt';
      const langMap = {
        js: 'javascript', ts: 'typescript', py: 'python', java: 'java', cpp: 'cpp', c: 'c',
        cs: 'csharp', go: 'go', rs: 'rust', php: 'php', rb: 'ruby', sql: 'sql', html: 'html',
        css: 'css', json: 'json', yml: 'yaml', yaml: 'yaml', md: 'markdown', xml: 'xml', sh: 'shell', txt: 'plaintext'
      };
      const language = langMap[ext] || 'plaintext';
      const newId = Math.random().toString(36).substring(2, 9);
      const newTab = { id: newId, name: file.name, content: String(reader.result || ''), language };
      const nextTabs = [...tabs, newTab];
      setTabs(nextTabs);
      setActiveTabId(newId);
      triggerSave(nextTabs, newId);
      showToast(`Imported ${file.name}.`);
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

  const addImages = (fileList) => {
    const selected = Array.from(fileList || []).filter((file) => file.type.startsWith('image/'));
    if (!selected.length) return;
    const oversized = selected.find((file) => file.size > MAX_IMAGE_BYTES);
    if (oversized) {
      showToast(`${oversized.name} is too large. Please use an image under 4 MB.`);
      return;
    }
    selected.forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        const image = {
          id: Math.random().toString(36).substring(2, 9),
          name: file.name,
          dataUrl: String(reader.result || ''),
        };
        setImages((prev) => {
          const next = [...prev, image];
          triggerSave(tabsRef.current, activeTabIdRef.current, next);
          return next;
        });
      };
      reader.readAsDataURL(file);
    });
    showToast(selected.length === 1 ? `Attached ${selected[0].name}.` : `Attached ${selected.length} images.`);
  };

  const handleImageInput = (event) => {
    addImages(event.target.files);
    event.target.value = '';
  };

  const handleImageDrop = (event) => {
    event.preventDefault();
    setIsDraggingImage(false);
    addImages(event.dataTransfer.files);
  };

  const removeImage = (id) => {
    setImages((prev) => {
      const next = prev.filter((img) => img.id !== id);
      triggerSave(tabsRef.current, activeTabIdRef.current, next);
      return next;
    });
  };

  const copyImageDataUrl = (dataUrl) => {
    navigator.clipboard.writeText(dataUrl);
    showToast('Image data URL copied.');
  };

  const downloadImage = (image) => {
    const link = document.createElement('a');
    link.href = image.dataUrl;
    link.download = image.name || 'image.png';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('Image downloaded.');
  };

  const resetWorkspace = () => {
    try {
      localStorage.removeItem('devmint-codeshare-workspace');
    } catch {
      // ignore storage errors
    }
    setTabs([
      { id: '1', name: 'Notes.txt', content: '// Write or paste anything here...\n', language: 'plaintext' }
    ]);
    setActiveTabId('1');
    setImages([]);
    setHasUncopiedChanges(false);
    navigate('/share');
  };

  // UI Setup & Helpers
  const activeTab = tabs.find(t => t.id === activeTabId) || tabs[0];
  const currentHash = typeof window !== 'undefined' && (window.location.hash.startsWith('#z=') || window.location.hash.startsWith('#s=')) ? window.location.hash : '';
  const shareUrl = roomId ? `${window.location.origin}/share/${roomId}${currentHash}` : '';
  const whatsappUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(`Collaborate with me on this real-time DevMint workspace: ${shareUrl}`)}`;

  const resources = [
    { title: "Real-time Collaboration Docs", url: "https://devmint-tools.vercel.app" },
    { title: "Monaco Editor Shortcut Reference", url: "https://code.visualstudio.com/shortcuts/keyboard-shortcuts-windows.pdf" }
  ];

  if (isLoading) {
    return (
      <div className="tool-page h-full flex flex-col overflow-y-auto justify-center items-center py-20">
        <RefreshCw className="animate-spin text-[var(--accent-primary)] mb-4" size={48} />
        <p className="text-[var(--text-secondary)] font-medium">Retrieving shared workspace...</p>
      </div>
    );
  }

  return (
    <div className="tool-page h-full flex flex-col overflow-y-auto">
      {/* Toast Alert */}
      {toast && (
        <div className={`toast-notification ${toastHiding ? 'hiding' : ''}`}>
          <Info size={16} className="text-[var(--accent-primary)]" />
          <span>{toast}</span>
        </div>
      )}

      {/* Header */}
      <header className="tool-header">
        <div>
          <div className="flex items-center gap-2 flex-nowrap">
            <h2>Collaborative Code & Note Share</h2>
            <div className="info-guide-wrapper shrink-0">
              <button className="info-guide-btn" type="button" aria-label="Quick Guide">
                <Info size={16} />
              </button>
              <div className="info-guide-tooltip">
                <h4 className="tooltip-title">Quick Guide</h4>
                <ul className="tooltip-list">
                  <li>Manage multiple files/notes in a single session by clicking <strong>+</strong> to add tabs.</li>
                  <li>Toggle between Plain Text, JavaScript, HTML, SQL, etc., for syntax highlight.</li>
                  <li>A 2-second edit lock keeps your cursor steady while typing.</li>
                  <li>Drag an image into the footer drop zone to attach it to the workspace.</li>
                  <li>Paste formats, lists, JSON payloads, snippets, or general notes.</li>
                </ul>
              </div>
            </div>
          </div>
          <p>Create a shared live workspace. Edit notes, formats, or codes together. Changes save and sync automatically.</p>
        </div>
        <div className="flex flex-wrap gap-2 relative z-20">
          <button className="secondary-button flex items-center gap-2" onClick={resetWorkspace}>
            New Workspace
          </button>
          <button className="secondary-button flex items-center gap-2" onClick={() => setSharePanelOpen((v) => !v)}>
            <Clock size={16} />
            Share Options
          </button>
          {tabs.length + images.length > 0 && (
            <button className="secondary-button flex items-center gap-2" onClick={downloadAllFiles}>
              <Download size={16} />
              Download All ({tabs.length + images.length})
            </button>
          )}
          <button className="primary-button flex items-center gap-2" onClick={createShareLink}>
            {copied ? <Check size={16} /> : (roomId && !roomError ? <Copy size={16} /> : <Share2 size={16} />)}
            {roomId && !roomError ? (copied ? 'Copied' : 'Copy Link') : 'Create Share Link'}
          </button>
          {roomId && !roomError && (
            <button className="secondary-button flex items-center gap-2" onClick={stopSharing} title="Stop sharing and revoke this link">
              <ShieldOff size={16} />
              Stop Sharing
            </button>
          )}

          {roomId && (
            <MintMenu
              className="share-menu-control"
              triggerClassName="secondary-button flex items-center gap-2"
              ariaLabel="Share workspace"
              showChevron={false}
              label={<><Share2 size={16} /><span>Share</span></>}
              items={[
                {
                  label: 'Share via WhatsApp',
                  icon: <Send size={14} />,
                  onClick: () => window.open(whatsappUrl, '_blank', 'noopener,noreferrer'),
                },
                ...(typeof navigator !== 'undefined' && typeof navigator.share === 'function'
                  ? [{
                      label: 'System Share',
                      icon: <Share2 size={14} />,
                      onClick: () => navigator.share({
                        title: 'DevMint Live Workspace',
                        text: 'Collaborate with me on this real-time DevMint workspace:',
                        url: shareUrl,
                      }).catch(() => { }),
                    }]
                  : []),
              ]}
            />
          )}
        </div>
      </header>

      {/* Room error banner (never silently redirect away from /share/:id) */}
      {roomError && (
        <div className="glass-panel p-4 mb-4 flex flex-wrap items-center justify-between gap-3 border border-amber-500/40">
          <div className="flex items-center gap-3">
            <AlertTriangle size={20} className="text-amber-400 shrink-0" />
            <div>
              <strong>
                {roomError === 'expired'
                  ? 'This share link has expired.'
                  : 'This shared workspace could not be found.'}
              </strong>
              <p className="text-sm text-[var(--text-secondary)] m-0">
                The owner may have stopped sharing it, or the link expired. You can start a new workspace or create a fresh share link below.
              </p>
            </div>
          </div>
          <button className="primary-button" onClick={resetWorkspace}>Start New Workspace</button>
        </div>
      )}

      {/* Share Options Panel (Modern Tag-Based Expiry, File Cap & Selective File Picker) */}
      {sharePanelOpen && (
        <div className="glass-panel share-options-panel">
          <div className="share-options-header">
            <div>
              <h3 className="share-options-title">
                <Share2 size={16} /> Share Options
              </h3>
              <p className="share-options-subtitle">
                Click any tag to select or deselect. Your share link updates automatically.
              </p>
            </div>
            <button
              type="button"
              className="tab-close-btn"
              style={{ width: '28px', height: '28px' }}
              onClick={() => setSharePanelOpen(false)}
              title="Close Share Options"
              aria-label="Close Share Options"
            >
              <X size={16} />
            </button>
          </div>

          <div className="share-options-grid">
            <div className="share-option-group">
              <div className="share-option-label">
                <span className="flex items-center gap-1.5">
                  <Clock size={13} /> Link Expiry
                </span>
              </div>
              <div className="share-tag-row">
                {[
                  { value: 'infinite', label: '∞ Infinite' },
                  { value: '1h', label: '1 Hour' },
                  { value: '24h', label: '24 Hours' },
                  { value: '7d', label: '7 Days' },
                  { value: '30d', label: '30 Days' },
                ].map((opt) => {
                  const isSelected = expiresIn === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      className={`share-tag-pill ${isSelected ? 'selected' : ''}`}
                      onClick={() => {
                        const next = isSelected && opt.value !== 'infinite' ? 'infinite' : opt.value;
                        setExpiresIn(next);
                        if (roomId && !roomError) triggerSave(tabs, activeTabId, images);
                      }}
                    >
                      {isSelected && <Check size={13} />}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="share-option-group">
              <div className="share-option-label">
                <span>Max Files to Share</span>
              </div>
              <div className="share-tag-row">
                {[0, 1, 2, 3, 5, 10].map((count) => {
                  const isSelected = shareLimitCount === count;
                  return (
                    <button
                      key={count}
                      type="button"
                      className={`share-tag-pill ${isSelected ? 'selected' : ''}`}
                      onClick={() => setShareLimitCount(isSelected && count !== 0 ? 0 : count)}
                    >
                      {isSelected && <Check size={13} />}
                      <span>{count === 0 ? 'All Files' : `${count} ${count === 1 ? 'File' : 'Files'}`}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="share-option-group">
            <div className="share-option-label">
              <span>
                Select Files ({(selectedTabIds ? selectedTabIds.length : tabs.length) + (selectedImageIds ? selectedImageIds.length : images.length)} of {tabs.length + images.length} selected)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="share-mini-link"
                  onClick={() => {
                    setSelectedTabIds(null);
                    setSelectedImageIds(null);
                  }}
                >
                  Select All
                </button>
                <button
                  type="button"
                  className="share-mini-link"
                  onClick={() => {
                    setSelectedTabIds(tabs[0] ? [tabs[0].id] : []);
                    setSelectedImageIds([]);
                  }}
                >
                  Only First File
                </button>
              </div>
            </div>

            <div className="share-tag-row">
              {tabs.map((t) => {
                const selected = !selectedTabIds || selectedTabIds.includes(t.id);
                return (
                  <button
                    key={t.id}
                    type="button"
                    className={`share-tag-pill file-tag ${selected ? 'selected' : 'deselected'}`}
                    onClick={() => {
                      const base = selectedTabIds || tabs.map((x) => x.id);
                      if (selected) {
                        const next = base.filter((id) => id !== t.id);
                        setSelectedTabIds(next);
                      } else {
                        setSelectedTabIds([...new Set([...base, t.id])]);
                      }
                    }}
                    title={selected ? 'Click to deselect' : 'Click to select'}
                  >
                    <FileText size={13} />
                    <span>{t.name}</span>
                    {selected && <Check size={13} />}
                  </button>
                );
              })}

              {images.map((img) => {
                const selected = !selectedImageIds || selectedImageIds.includes(img.id);
                return (
                  <button
                    key={img.id}
                    type="button"
                    className={`share-tag-pill file-tag ${selected ? 'selected' : 'deselected'}`}
                    onClick={() => {
                      const base = selectedImageIds || images.map((x) => x.id);
                      if (selected) {
                        setSelectedImageIds(base.filter((id) => id !== img.id));
                      } else {
                        setSelectedImageIds([...new Set([...base, img.id])]);
                      }
                    }}
                    title={selected ? 'Click to deselect' : 'Click to select'}
                  >
                    <ImageIcon size={13} />
                    <span>{img.name}</span>
                    {selected && <Check size={13} />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="share-options-footer">
            <div className="text-xs text-[var(--text-secondary)]">
              {expiresAt
                ? `Current link expires: ${new Date(expiresAt).toLocaleString()}`
                : 'Portable snapshot included automatically when under ~21 KB.'}
            </div>
            <div className="flex flex-wrap gap-3">
              <button type="button" className="secondary-button" onClick={copyPortableSnapshot}>
                Copy Portable Snapshot
              </button>
              <button type="button" className="primary-button" onClick={createShareLink}>
                {roomId && !roomError ? 'Update & Copy Link' : 'Share Selected'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Workspace Layout */}
      <div className="share-layout flex-1">

        {/* Left Side: Tabs + Editor */}
        <div className="workspace-panel glass-panel" style={{ flex: 1 }}>

          {/* Tabs Row */}
          <div className="editor-tabs-container custom-scrollbar">
            {tabs.map((tab) => (
              <div
                key={tab.id}
                className={`editor-tab ${tab.id === activeTabId ? 'active' : ''}`}
                onClick={() => {
                  setActiveTabId(tab.id);
                  triggerSave(tabs, tab.id);
                }}
              >
                <FileText size={14} className="text-[var(--text-secondary)]" />
                <span className="tab-name-span" title={tab.name}>{tab.name}</span>
                {tabs.length > 1 && (
                  <button
                    type="button"
                    className="tab-close-btn"
                    onClick={(e) => deleteTab(tab.id, e)}
                    title="Delete this tab"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
            ))}
            <button className="add-tab-btn" onClick={addTab} title="Add a new notebook tab">
              <Plus size={16} />
            </button>
          </div>

          {/* Subheader Controls */}
          <div className="editor-controls-bar">
            <div className="controls-left">
              <input
                type="text"
                className="rename-input"
                value={activeTab?.name || ''}
                onChange={(e) => handleRenameTab(e.target.value)}
                placeholder="Rename tab..."
                title="Change active tab name"
              />
              <CustomSelect
                value={activeTab?.language || 'plaintext'}
                onChange={(e) => handleLanguageChange(e.target.value)}
                options={[
                  { value: 'plaintext', label: 'Plain Text' },
                  ...LANGUAGES.map(lang => ({ value: lang.id, label: lang.name }))
                ]}
              />
            </div>
              <div className="controls-right">
                <input ref={fileInputRef} type="file" accept=".txt,.js,.ts,.jsx,.tsx,.py,.java,.cpp,.c,.cs,.go,.rs,.php,.rb,.sql,.html,.css,.json,.yml,.yaml,.md,.xml,.sh" onChange={uploadCodeFile} style={{ display: 'none' }} />
                <button className="secondary-button flex items-center gap-1.5" onClick={() => fileInputRef.current?.click()} title="Import a code/text file">
                  <Upload size={14} />
                  <span>Import</span>
                </button>
                <button className="secondary-button flex items-center gap-1.5" onClick={downloadActiveTab} title="Download active tab as a file">
                  <Download size={14} />
                  <span>Download</span>
                </button>
                <button
                  className={`secondary-button flex items-center gap-1.5 transition-all ${
                    hasUncopiedChanges ? 'border-[var(--accent-primary)] shadow-[0_0_8px_rgba(59,130,246,0.3)] animate-pulse' : ''
                  }`}
                  style={{ 
                    padding: '4px 10px', 
                    fontSize: '0.8rem', 
                    height: '28px', 
                    minWidth: 'fit-content'
                  }}
                  onClick={copyActiveTabContent}
                  title={hasUncopiedChanges ? "New remote changes! Copy active tab content" : "Copy active tab editor content to clipboard"}
                >
                  {editorCopied ? <Check size={14} /> : <Copy size={14} />}
                  <span>{editorCopied ? 'Copied' : 'Copy Content'}</span>
                  {hasUncopiedChanges && (
                    <span className="relative flex h-2 w-2 ml-1 shrink-0">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[var(--accent-primary)] opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-[var(--accent-primary)]"></span>
                    </span>
                  )}
                </button>
                <span className="status-pill" title="Status of connection and backend saving">
                  <span className={`status-dot ${syncStatus}`} />
                  <span>
                    {syncStatus === 'local' && 'Local Workspace'}
                    {syncStatus === 'syncing' && 'Saving Changes...'}
                    {syncStatus === 'synced' && 'Synced & Live'}
                    {syncStatus === 'error' && 'Sync Connection Error'}
                  </span>
                </span>
              </div>
          </div>

          {/* Monaco Editor Pane */}
          <div className="monaco-editor-wrapper">
            <Editor
              height="100%"
              defaultLanguage="plaintext"
              language={activeTab?.language || 'plaintext'}
              beforeMount={defineDevMintThemes}
              theme={getDevMintMonacoTheme(theme)}
              value={activeTab?.content || ''}
              onChange={handleContentChange}
              options={{
                minimap: { enabled: false },
                fontSize: 14,
                fontFamily: 'var(--font-mono)',
                padding: { top: 16 },
                scrollBeyondLastLine: false,
                smoothScrolling: true,
                cursorBlinking: 'smooth',
                cursorSmoothCaretAnimation: 'on',
                wordWrap: 'on',
                automaticLayout: true,
                fixedOverflowWidgets: false,
                bracketPairColorization: { enabled: true },
                scrollbar: {
                  alwaysConsumeMouseWheel: false
                }
              }}
            />
          </div>

          {/* Image sharing — drag & drop or upload from the editor footer */}
          <div className="image-share-section">
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleImageInput}
              style={{ display: 'none' }}
            />
            <div
              className={`image-dropzone${isDraggingImage ? ' dragging' : ''}`}
              role="button"
              tabIndex={0}
              onClick={() => imageInputRef.current?.click()}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  imageInputRef.current?.click();
                }
              }}
              onDragOver={(event) => {
                event.preventDefault();
                setIsDraggingImage(true);
              }}
              onDragLeave={() => setIsDraggingImage(false)}
              onDrop={handleImageDrop}
              title="Attach images to this workspace"
            >
              <ImageIcon size={18} className="image-dropzone-icon" />
              <div className="image-dropzone-copy">
                <span className="image-dropzone-title">
                  Drag &amp; drop an image here, or <strong>click to upload</strong>
                </span>
                <span className="image-dropzone-hint">PNG, JPG, GIF, SVG or WebP · up to 4 MB each</span>
              </div>
            </div>

            {images.length > 0 && (
              <div className="image-attachments">
                {images.map((img) => (
                  <div key={img.id} className="image-attachment">
                    <img src={img.dataUrl} alt={img.name} />
                    <span className="image-attachment-name" title={img.name}>{img.name}</span>
                    <div className="image-attachment-actions">
                      <button className="secondary-button" style={{ padding: '2px 6px', fontSize: '0.7rem' }} onClick={() => copyImageDataUrl(img.dataUrl)}>Copy</button>
                      <button className="secondary-button" style={{ padding: '2px 6px', fontSize: '0.7rem' }} onClick={() => downloadImage(img)}>Save</button>
                      <button className="secondary-button" style={{ padding: '2px 6px', fontSize: '0.7rem' }} onClick={() => removeImage(img.id)}>Remove</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

      </div>

      <ResourceLinks links={resources} />
    </div>
  );
}
