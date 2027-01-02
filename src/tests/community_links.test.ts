import assert from 'node:assert/strict';
import { sanitizeCommunityUrl } from '../lib/community/communityLinks';

// Valid links are accepted and normalised to https.
assert.equal(sanitizeCommunityUrl('whatsapp_group', 'https://chat.whatsapp.com/AbC123'), 'https://chat.whatsapp.com/AbC123');
assert.equal(sanitizeCommunityUrl('telegram_channel', 't.me/calibrall'), 'https://t.me/calibrall');
assert.equal(sanitizeCommunityUrl('whatsapp_channel', 'https://whatsapp.com/channel/0029Vabc'), 'https://whatsapp.com/channel/0029Vabc');
assert.equal(sanitizeCommunityUrl('x_account', 'http://twitter.com/calibrall'), 'https://twitter.com/calibrall');
assert.equal(sanitizeCommunityUrl('x_account', 'https://x.com/calibrall#top'), 'https://x.com/calibrall');

// Empty means "not set".
assert.equal(sanitizeCommunityUrl('x_account', '   '), '');

// Wrong host, wrong scheme, tricks and wrong type are rejected.
assert.equal(sanitizeCommunityUrl('whatsapp_group', 'https://evil.com/chat.whatsapp.com'), null);
assert.equal(sanitizeCommunityUrl('whatsapp_group', 'https://chat.whatsapp.com.evil.com/x'), null);
assert.equal(sanitizeCommunityUrl('telegram_channel', 'javascript:alert(1)'), null);
assert.equal(sanitizeCommunityUrl('x_account', 'https://user:pw@x.com/a'), null);
assert.equal(sanitizeCommunityUrl('whatsapp_channel', 'https://whatsapp.com/'), null);
assert.equal(sanitizeCommunityUrl('x_account', 'https://t.me/calibrall'), null);
assert.equal(sanitizeCommunityUrl('unknown', 'https://x.com/a'), null);
assert.equal(sanitizeCommunityUrl('x_account', 'https://x.com/'), null);
console.log('community_links: ok');
