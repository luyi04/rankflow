/** Mirrors demo-watchlist.json. Kept as TypeScript so scripts/test-owner.js can compile keyset.ts without --resolveJsonModule. */
const demoWatchlist = {
  "_comment": "SAMPLE/PLACEHOLDER data for local DEMO mode only. Not a live Base watchlist.",
  "settings": {
    "recordId": "rec_wl_demo",
    "watchlist_id": "default",
    "name": "Demo (sample)",
    "marketplace": "amazon.com",
    "zip": "10001",
    "top_n": 190,
    "sponsored": false,
    "schedule_note": "Tắt lịch",
    "schedule_enabled": false,
    "schedule_days": [
      "Tue",
      "Wed",
      "Thu",
      "Fri"
    ],
    "schedule_time": "09:55"
  },
  "items": [
    {
      "recordId": "rec_item_demo_1",
      "watchlist_id": "default",
      "asin": "B0SAMPLE01",
      "keyword": "sample ceramic mug",
      "enabled": true,
      "group": "Sample mugs",
      "owner": null
    },
    {
      "recordId": "rec_item_demo_2",
      "watchlist_id": "default",
      "asin": "B0SAMPLE01",
      "keyword": "sample coffee cup",
      "enabled": true,
      "group": "Sample mugs",
      "owner": null
    },
    {
      "recordId": "rec_item_demo_3",
      "watchlist_id": "default",
      "asin": "B0SAMPLE02",
      "keyword": "sample porch decor",
      "enabled": true,
      "group": "Sample decor",
      "owner": null
    }
  ]
} as const;

export default demoWatchlist;
