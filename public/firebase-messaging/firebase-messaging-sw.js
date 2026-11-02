/* Queki — Legacy scoped Firebase Messaging service worker (/firebase-messaging/firebase-messaging-sw.js).
 * Kept so existing push subscriptions registered under /firebase-messaging/ continue
 * displaying notifications on WebKit/Safari and navigating cleanly until the client
 * opens Queki and migrates its push registration to the root "/" PWA worker.
 */
importScripts('/push-sw.js');
