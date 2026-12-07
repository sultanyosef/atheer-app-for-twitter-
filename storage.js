export const APP_KEYS = {
  profile: 'atheer.profile',
  posts: 'atheer.posts',
  articles: 'atheer.articles',
  videos: 'atheer.videos',
  logs: 'atheer.logs',
  entryMode: 'atheer.entryMode'
};

function getStorage() {
  return window.miniappsAI?.storage || null;
}

export async function readStore(key, fallback, seed, onError) {
  try {
    const storage = getStorage();
    const raw = storage?.getItem
      ? await storage.getItem(key)
      : window.localStorage?.getItem(key);
    if (raw === null || raw === undefined) {
      const value = JSON.stringify(seed);
      if (storage?.setItem) await storage.setItem(key, value);
      else window.localStorage?.setItem(key, value);
      return seed;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(fallback)
      ? (Array.isArray(parsed) ? parsed : fallback)
      : (parsed && typeof parsed === 'object' ? parsed : fallback);
  } catch (error) {
    console.error(`Could not read ${key}`, error);
    onError?.('errors.load');
    return fallback;
  }
}

export async function saveStore(key, value, onError) {
  try {
    const storage = getStorage();
    const serialized = JSON.stringify(value);
    if (storage?.setItem) await storage.setItem(key, serialized);
    else window.localStorage?.setItem(key, serialized);
    return true;
  } catch (error) {
    console.error(`Could not save ${key}`, error);
    onError?.('errors.save');
    return false;
  }
}
