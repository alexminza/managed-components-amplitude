# Amplitude Managed Component

## Supported Event Types

`pageview`, `ecommerce`, `event`

## General Information

This Managed Component (MC) uses [Amplitude’s HTTP API v2](https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys). It employs the Fetch API to send server-side requests to Amplitude’s endpoint. The MC stores device and session IDs on the client. The caller supplies the user ID ([#22](https://github.com/managed-components/amplitude/issues/22)). The [local event counter](src/index.ts) advances in storage, but the outgoing request omits the optional `event_id` ([#35](https://github.com/managed-components/amplitude/issues/35)).

### Zaraz identity workaround

Zaraz can send an automatic pageview and a queued `zaraz.track()` from one browser request to separate Worker invocations. Both can read empty storage and generate different IDs for one visit. See [Cloudflare adapter #37](https://github.com/cloudflare/managed-component-to-cloudflare-worker/issues/37).

In the custom tool’s **Default Fields**, map [Zaraz Random Number](#zaraz-random-number-string-optional) and [Zaraz Timestamp](#zaraz-timestamp-milliseconds-string-optional) for all actions. No Context Enricher is required.

- **Device ID** — The component uses the explicit `device_id` first, then the stored ID. If neither exists, it derives a [UUIDv5](https://www.rfc-editor.org/rfc/rfc9562.html#section-5.5) from `<zaraz_timestamp_ms>-<zaraz_random>` in the namespace derived from `api_key`. If either request field is missing, each call generates its own UUIDv4 instead. [Cloudflare #38](https://github.com/cloudflare/managed-component-to-cloudflare-worker/issues/38) requests a shared UUIDv4.
- **Session ID** — When the session is missing or has [expired](https://github.com/managed-components/amplitude/issues/23), both calls use `zaraz_timestamp_ms`. Without it, each call uses its own clock.

The component [shares the IDs directly with the data layer](https://github.com/managed-components/amplitude/issues/20) when enabled. Both calls can push the same ID pair. This workaround only coordinates events within one browser request.

**When to remove** — After Cloudflare fixes #37, test in Zaraz Preview with both fields unset. Verify that a pageview and a queued event share both IDs on a fresh visit and after session expiry. Remove the workaround only if the device ID also survives session expiry.

### Zaraz configuration workarounds

- Use a manual **Event** action with **All Tracks** because the automated **Events** action skips the `event` listener. [Cloudflare #34](https://github.com/cloudflare/managed-component-to-cloudflare-worker/issues/34)
- Enter the Amplitude project API key directly in `api_key`. Zaraz can pass unresolved variable references to the Worker. [Cloudflare #35](https://github.com/cloudflare/managed-component-to-cloudflare-worker/issues/35)

---

## Tool Settings

#### API Key `string` _required_

`api_key` Enter the API key for the Amplitude project that should receive events. To [find your API key](https://amplitude.com/docs/apis/authentication#find-your-api-key-and-secret-key), open **Settings → Projects** in Amplitude and select the project. On the **General** tab, choose **Manage** next to **API Key**.

#### Share Device and Session IDs `boolean` _optional_

`data_layer_identity` Share the [device and session IDs](https://amplitude.com/docs/sdks/analytics/browser/browser-sdk-2/identity-and-sessions#how-the-sdk-chooses-identifiers-on-load) with the [data layer](https://developers.google.com/tag-platform/tag-manager/datalayer) on each pageview and when a new session starts ([#20](https://github.com/managed-components/amplitude/issues/20)). Off by default. Enable with `true` or the [string](https://github.com/cloudflare/managed-component-to-cloudflare-worker/blob/ac4adcebf49ecc5fb59851ce268e8cb20af64a24/src/handler.ts#L110-L121) `"true"`. A positive `session_timeout` is included as `amplitude_identity.sessionTimeout` in milliseconds.

Sharing requires [script permission](https://managedcomponents.dev/specs/manifest/permissions/) for [`client.execute()`](https://managedcomponents.dev/specs/client/execute/). A [`device_id` override](src/identity.test.ts) affects only that event.

#### Data Layer Event Name `string` _optional_

`data_layer_event_name` Override the [default event name](src/index.ts) `amplitude_identity`. With [Zaraz data layer compatibility](https://developers.cloudflare.com/zaraz/advanced/datalayer-compatibility/), exclude the configured event name from All Tracks actions forwarding events to Amplitude ([#19](https://github.com/managed-components/amplitude/issues/19)).

#### Minimun Id Length `Integer`, _optional_

`min_id_length` Use this field to override the Device IDs and User IDs minimum length. For more information, see Amplitude's docs for [Options](https://www.docs.developers.amplitude.com/analytics/apis/http-v2-api/#options).

#### Session Timeout `Integer`, _optional_

`session_timeout` Set the inactivity timeout in milliseconds ([#23](https://github.com/managed-components/amplitude/issues/23)). Leave it unset for session-scoped storage. Use `1800000` to match the [Browser SDK’s default](https://amplitude.com/docs/sdks/analytics/browser/browser-sdk-2/identity-and-sessions#how-sessions-work). Each event refreshes the [expiry](https://managedcomponents.dev/specs/client/set/) without changing the [session start](https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys). After expiry, the [next event](src/session.test.ts) starts a new session.

## Fields Description

Fields are properties that can/must be sent with certain events.

### Required Fields

##### Event Type `string` _required_

`event_type` The [component](src/index.ts) uses `pageview` for pageviews, `payload.event_type` for ordinary events, and `event.name` for [ecommerce events](#ecommerce). For example, in WebCM, `webcm.track('event', {event_type: 'signup'})` sends `event_type: 'signup'`.

---

### Optional Fields

Amplitude distinguishes between Event Properties, User Properties, and Group Properties. To use these features, follow the instructions below.

##### EU Data Residency `boolean` _optional_

`eu_data` Set this field to boolean `true` on each event for an [Amplitude EU project](https://amplitude.com/docs/apis/analytics/http-v2). For the default region, omit the field or use boolean `false`. The [component](src/index.ts) reads the top-level event payload. In [Zaraz](https://developers.cloudflare.com/zaraz/advanced/load-custom-managed-component/), use a default field for all actions. The tool setting alone has no effect, and the string `"false"` selects the EU host ([#34](https://github.com/managed-components/amplitude/issues/34)).

##### Event Properties `object` _optional_

`event_properties` The [component](src/index.ts) sends payload fields as event properties by default. It routes fields prefixed with `user_` to `user_properties` and those prefixed with `groups_` to `groups`. It excludes `eu_data` and the [Zaraz request fields](#zaraz-identity-workaround) `zaraz_random` and `zaraz_timestamp_ms` from `event_properties`.

##### User Properties `object` _optional_

`user_properties` To send `user_properties`, name your fields/event parameters with the prefix `"user_"`. For example, in WebCM: `webcm.track('event', { event_type: 'signup', user_name: 'My Name' })`. Since in WebCM, all event properties are automatically directed to the tool without the need for mapping configuration, the following code should add `user_name` to `user_properties`. It will omit the prefix from the property name, so it will send `name` as the key and `My Name` as the value.

##### Groups `object` _optional_

`groups` To send the `groups` property, name your fields/event parameters with the prefix `“groups_”`. For example, in WebCM: `webcm.track('event', {event_type: 'signup', groups_company: 'My Company Name'})`. Since in WebCM all of the event properties are automatically directed to the tool (without the need for mapping configuration), the following code should end up adding `groups_company` to `groups`. It will omit the prefix from the property name, so it will send `company` as the key and `My Company Name` as the value.

##### Zaraz Random Number `string` _optional_

`zaraz_random` In Zaraz **Default Fields**, enter `{{ system.misc.random }}`. Use with `zaraz_timestamp_ms` for the [Zaraz identity workaround](#zaraz-identity-workaround).

##### Zaraz Timestamp (Milliseconds) `string` _optional_

`zaraz_timestamp_ms` In Zaraz **Default Fields**, enter `{{ system.misc.timestampMilliseconds }}`. The component excludes both [request fields](https://developers.cloudflare.com/zaraz/reference/context/) from Amplitude event properties.

##### User ID `string` _optional_

`user_id` Identifies a known user in [Amplitude](https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys). For [WebCM](https://github.com/cloudflare/webcm/blob/8fb1eb25dd242a36cc8ae5d7a62488862edc79b1/src/server.ts#L128-L135) ecommerce events, the [top-level ID takes precedence](src/user-id.test.ts) over `ecommerce.user_id` ([#22](https://github.com/managed-components/amplitude/issues/22)). The component uses the same ID for `user_id` and `user_properties.id` and omits both when no ID is supplied.

---

## Ecommerce

The component [uppercases the native `currency` field](src/revenue.test.ts) for [Amplitude currency conversion](https://amplitude.com/docs/data/currency-conversion#enabling-conversion) and preserves the original `event_properties.currency` ([#18](https://github.com/managed-components/amplitude/issues/18)). For example, [Zaraz’s `usd`](https://developers.cloudflare.com/zaraz/web-api/ecommerce/#product-viewed) becomes `USD`. Conversion requires price or revenue.

This MC reports [ecommerce revenue](https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys) for two events ([#21](https://github.com/managed-components/amplitude/issues/21)).

1. Order Completed
2. Order Refunded — [numeric refunds](src/refund.test.ts) of either sign are sent as [negative revenue](https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys). Zero stays zero ([#30](https://github.com/managed-components/amplitude/issues/30)).

Use the [Zaraz event name](https://developers.cloudflare.com/zaraz/web-api/ecommerce/#list-of-supported-events) as `name`. For [Checkout Started](https://amplitude.com/docs/data/sources/instrument-checkout-funnel#checkout-event-spec), [quotes and explicit amounts](src/revenue.test.ts) stay in `event_properties` without [deriving revenue from the quote](https://github.com/managed-components/amplitude/issues/21#issuecomment-8231815520).

1. `revenue`, `total` or `value` (the first non-null [amount](https://developers.cloudflare.com/zaraz/web-api/ecommerce/#list-of-supported-parameters), including zero)
2. `products` - an [optional array](https://developers.cloudflare.com/zaraz/web-api/ecommerce/#list-of-supported-parameters) of products ([#31](https://github.com/managed-components/amplitude/issues/31)). Explicit `productId` and `quantity` take precedence. The [mapper](src/products.test.ts) joins IDs only if every item has one and sums [quantities](https://developers.cloudflare.com/zaraz/web-api/ecommerce/#product-list-viewed) only if every item has a whole quantity. Only integers reach the native `quantity` field.

So for example, in WebCM the following snippet:

```javascript
webcm.track('ecommerce', {
  name: 'Order Completed',
  order_id: '1234',
  total: 30.0,
  revenue: 25.0,
  shipping: 3,
  tax: 2,
  coupon: 'winter-sale',
  currency: 'USD',
  products: [
    {
      product_id: '1111product',
      sku: '1234',
      name: 'Shorts',
      price: 10,
      quantity: 2,
      category: 'shorts',
    },
    {
      product_id: '2222product',
      sku: '5678',
      name: 'T-shirt',
      price: 2.5,
      quantity: 2,
      category: 'T-shirts',
    },
  ],
})
```

For this [order](https://developers.cloudflare.com/zaraz/web-api/ecommerce/#list-of-supported-parameters), the component sends these [HTTP V2 fields](https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys) alongside the original products in `event_properties`.

- `currency` — `USD`
- `productId` — `1111product,2222product`
- `quantity` — `4`
- `revenue` — `25.0`
- `revenueType` — `Purchase`

---
