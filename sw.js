// Service Worker for Pa Gerry's Point of Sale System
const CACHE_NAME = 'pagerrys-pos-v1';
const urlsToCache = [
    '/',
    '/index.html',
    'https://www.gstatic.com/firebasejs/9.6.1/firebase-app-compat.js',
    'https://www.gstatic.com/firebasejs/9.6.1/firebase-auth-compat.js',
    'https://www.gstatic.com/firebasejs/9.6.1/firebase-firestore-compat.js',
    'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css'
];

// Install Service Worker
self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(cache => {
                console.log('Service Worker: Caching files');
                return cache.addAll(urlsToCache);
            })
            .then(() => {
                console.log('Service Worker: Installation complete');
                return self.skipWaiting();
            })
            .catch(error => {
                console.error('Service Worker: Installation failed', error);
            })
    );
});

// Activate Service Worker
self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys().then(cacheNames => {
            return Promise.all(
                cacheNames.map(cacheName => {
                    if (cacheName !== CACHE_NAME) {
                        console.log('Service Worker: Deleting old cache', cacheName);
                        return caches.delete(cacheName);
                    }
                })
            );
        }).then(() => {
            console.log('Service Worker: Activation complete');
            return self.clients.claim();
        })
    );
});

// Fetch Event - Handle Network Requests
self.addEventListener('fetch', event => {
    const request = event.request;
    const url = new URL(request.url);

    // Handle different types of requests
    if (isFirebaseRequest(request)) {
        // Firebase requests - try network first, fallback to cache
        event.respondWith(handleFirebaseRequest(request));
    } else if (isStaticAsset(request)) {
        // Static assets - serve from cache, update in background
        event.respondWith(handleStaticAsset(request));
    } else {
        // Other requests - network first with cache fallback
        event.respondWith(handleFetchRequest(request));
    }
});

// Handle Firebase Requests
function handleFirebaseRequest(request) {
    return fetch(request)
        .then(response => {
            // Cache successful Firebase responses
            if (response.ok) {
                const responseClone = response.clone();
                caches.open(CACHE_NAME).then(cache => {
                    cache.put(request, responseClone);
                });
            }
            return response;
        })
        .catch(() => {
            // Fallback to cache if network fails
            return caches.match(request)
                .then(cachedResponse => {
                    if (cachedResponse) {
                        console.log('Service Worker: Serving Firebase request from cache');
                        return cachedResponse;
                    }
                    throw new Error('No cached response for Firebase request');
                });
        });
}

// Handle Static Assets
function handleStaticAsset(request) {
    return caches.match(request)
        .then(cachedResponse => {
            if (cachedResponse) {
                // Serve from cache immediately
                fetch(request).then(response => {
                    // Update cache in background
                    if (response.ok) {
                        caches.open(CACHE_NAME).then(cache => {
                            cache.put(request, response);
                        });
                    }
                });
                return cachedResponse;
            }
            
            // If not in cache, fetch from network
            return fetch(request);
        });
}

// Handle General Fetch Requests
function handleFetchRequest(request) {
    return fetch(request)
        .then(response => {
            // Cache successful responses
            if (response.ok) {
                const responseClone = response.clone();
                caches.open(CACHE_NAME).then(cache => {
                    cache.put(request, responseClone);
                });
            }
            return response;
        })
        .catch(() => {
            // Fallback to cache if network fails
            return caches.match(request)
                .then(cachedResponse => {
                    if (cachedResponse) {
                        console.log('Service Worker: Serving request from cache');
                        return cachedResponse;
                    }
                    return new Response('Offline - No cached content available', {
                        status: 503,
                        statusText: 'Service Unavailable'
                    });
                });
        });
}

// Check if request is for Firebase
function isFirebaseRequest(request) {
    const url = new URL(request.url);
    return url.hostname.includes('firebaseio.com') || 
           url.hostname.includes('firebase.com') ||
           url.hostname.includes('googleapis.com');
}

// Check if request is for static asset
function isStaticAsset(request) {
    const url = new URL(request.url);
    return request.url.includes('firebasejs') ||
           request.url.includes('font-awesome') ||
           request.method === 'GET';
}

// Background Sync for Offline Operations
self.addEventListener('sync', event => {
    console.log('Service Worker: Background sync triggered', event.tag);
    
    if (event.tag === 'background-sync-sales') {
        event.waitUntil(syncOfflineSales());
    } else if (event.tag === 'background-sync-inventory') {
        event.waitUntil(syncOfflineInventory());
    }
});

// Sync Offline Sales
function syncOfflineSales() {
    return getOfflineData('offlineSales')
        .then(sales => {
            if (sales && sales.length > 0) {
                console.log(`Service Worker: Syncing ${sales.length} offline sales`);
                
                const syncPromises = sales.map(sale => {
                    // Try to sync each sale with Firebase
                    return fetch('https://pagerrysgrillsales.firebaseapp.com/api/sync-sales', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                        },
                        body: JSON.stringify(sale)
                    })
                    .then(response => {
                        if (response.ok) {
                            console.log('Service Worker: Sale synced successfully');
                            // Remove synced sale from offline storage
                            removeOfflineData('offlineSales', sale.id);
                        } else {
                            console.error('Service Worker: Failed to sync sale');
                        }
                        return response;
                    })
                    .catch(error => {
                        console.error('Service Worker: Error syncing sale', error);
                    });
                });
                
                return Promise.all(syncPromises);
            }
        })
        .catch(error => {
            console.error('Service Worker: Error syncing offline sales', error);
        });
}

// Sync Offline Inventory Updates
function syncOfflineInventory() {
    return getOfflineData('offlineInventory')
        .then(updates => {
            if (updates && updates.length > 0) {
                console.log(`Service Worker: Syncing ${updates.length} inventory updates`);
                
                const syncPromises = updates.map(update => {
                    return fetch('https://pagerrysgrillsales.firebaseapp.com/api/sync-inventory', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                        },
                        body: JSON.stringify(update)
                    })
                    .then(response => {
                        if (response.ok) {
                            console.log('Service Worker: Inventory update synced successfully');
                            removeOfflineData('offlineInventory', update.id);
                        }
                        return response;
                    })
                    .catch(error => {
                        console.error('Service Worker: Error syncing inventory update', error);
                    });
                });
                
                return Promise.all(syncPromises);
            }
        })
        .catch(error => {
            console.error('Service Worker: Error syncing inventory updates', error);
        });
}

// Get Offline Data from IndexedDB
function getOfflineData(storeName) {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('pagerrys-pos-db', 1);
        
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(storeName)) {
                resolve([]);
                return;
            }
            
            const transaction = db.transaction([storeName], 'readonly');
            const store = transaction.objectStore(storeName);
            const getAllRequest = store.getAll();
            
            getAllRequest.onerror = () => reject(getAllRequest.error);
            getAllRequest.onsuccess = () => resolve(getAllRequest.result);
        };
    });
}

// Remove Offline Data from IndexedDB
function removeOfflineData(storeName, id) {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('pagerrys-pos-db', 1);
        
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(storeName)) {
                resolve();
                return;
            }
            
            const transaction = db.transaction([storeName], 'readwrite');
            const store = transaction.objectStore(storeName);
            const deleteRequest = store.delete(id);
            
            deleteRequest.onerror = () => reject(deleteRequest.error);
            deleteRequest.onsuccess = () => resolve();
        };
    });
}

// Push Notifications
self.addEventListener('push', event => {
    console.log('Service Worker: Push message received', event);
    
    const options = {
        body: event.data ? event.data.text() : 'You have a new notification',
        icon: '/favicon.ico',
        badge: '/favicon.ico',
        vibrate: [100, 50, 100],
        data: {
            dateOfArrival: Date.now(),
            primaryKey: 1
        },
        actions: [
            {
                action: 'explore',
                title: 'View Details',
                icon: '/images/checkmark.png'
            },
            {
                action: 'close',
                title: 'Close',
                icon: '/images/xmark.png'
            }
        ]
    };
    
    event.waitUntil(
        self.registration.showNotification('Pa Gerry\'s POS', options)
    );
});

// Handle Notification Click
self.addEventListener('notificationclick', event => {
    console.log('Service Worker: Notification click received');
    
    event.notification.close();
    
    if (event.action === 'explore') {
        // Open the app to specific page
        event.waitUntil(
            clients.openWindow('/')
        );
    } else if (event.action === 'close') {
        // Just close the notification
        event.notification.close();
    } else {
        // Open the app when notification is clicked
        event.waitUntil(
            clients.openWindow('/')
        );
    }
});

// Periodic Background Sync (if supported)
if ('periodicSync' in self.registration) {
    self.addEventListener('periodicSync', event => {
        console.log('Service Worker: Periodic sync triggered', event.tag);
        
        if (event.tag === 'periodic-sync-data') {
            event.waitUntil(syncPeriodicData());
        }
    });
}

// Periodic Data Sync
function syncPeriodicData() {
    console.log('Service Worker: Running periodic data sync');
    
    // Sync any pending offline data
    return Promise.all([
        syncOfflineSales(),
        syncOfflineInventory()
    ]);
}

// Message Handling from Main App
self.addEventListener('message', event => {
    console.log('Service Worker: Message received from app', event.data);
    
    if (event.data && event.data.type === 'SKIP_WAITING') {
        self.skipWaiting();
    } else if (event.data && event.data.type === 'CACHE_UPDATED') {
        // Handle cache updates
        console.log('Service Worker: Cache updated', event.data.payload);
    } else if (event.data && event.data.type === 'SYNC_OFFLINE_DATA') {
        // Trigger manual sync
        if (event.data.dataType === 'sales') {
            syncOfflineSales();
        } else if (event.data.dataType === 'inventory') {
            syncOfflineInventory();
        }
    }
});

// Cache Cleanup
self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys().then(cacheNames => {
            return Promise.all(
                cacheNames.map(cacheName => {
                    // Keep only the current cache
                    if (cacheName !== CACHE_NAME) {
                        console.log('Service Worker: Deleting old cache', cacheName);
                        return caches.delete(cacheName);
                    }
                })
            );
        })
    );
});

// Network Status Monitoring
self.addEventListener('online', event => {
    console.log('Service Worker: App is now online');
    
    // Trigger sync when coming back online
    if ('serviceWorker' in navigator && 'sync' in window.ServiceWorkerRegistration.prototype) {
        self.registration.sync.register('background-sync-sales');
        self.registration.sync.register('background-sync-inventory');
    }
});

self.addEventListener('offline', event => {
    console.log('Service Worker: App is now offline');
});

// Error Handling
self.addEventListener('error', event => {
    console.error('Service Worker: Error occurred', event.error);
});

self.addEventListener('unhandledrejection', event => {
    console.error('Service Worker: Unhandled promise rejection', event.reason);
});