"""The deliberately small, auditable SDK instrumentation surface.

Draft evaluation MUST use get_identity_flags, never get_experiment_flag:
the latter records an exposure before the buyer sees anything.
"""


def buyer_exposure(sdk, lead, feature_name):
    sdk.track_exposure_event(
        feature_name=feature_name,
        identifier=lead["id"],
        value=lead["variant_key"],
        metadata={"experiment_id": lead["experiment_id"]},
    )
    sdk.flush_events()


def buyer_conversion(sdk, lead):
    sdk.track_event("demo_requested", identifier=lead["id"])
    sdk.flush_events()
