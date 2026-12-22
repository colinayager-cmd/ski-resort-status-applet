/* The user's Chamonix trip: its dates, and Claude's morning pick of where to ride each day. Edit with tools/trip.js. */
(function (root) {
  "use strict";
  const T = {
 "resort": "chamonix-mont-blanc",
 "from": "2027-01-04",
 "to": "2027-01-12",
 "picks": []
};
  if (typeof module === "object" && module.exports) module.exports = T;
  else root.SnowTrip = T;
})(typeof self !== "undefined" ? self : this);
