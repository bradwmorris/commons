"""Seed historical Note data before enabling the atomic Note contract."""


def seed(client):
    def create(operation):
        status, result = client.apply([operation])
        assert status == 200, result
        return result

    source = create(dict(op="create_object", local_ref="source", kind="source",
                         title="Synthetic excerpt source", description="Source passage for Note acceptance.",
                         fields=dict(source_kind="document", byline="Synthetic Author")))["local_refs"]["source"]
    passage = "The recordshows a different result for 東京."
    prefix = "Notes 🌿\n\n"
    artifact = create(dict(op="save_artifact", object_id=source, expected_revision=1,
                           artifact=dict(kind="document", body=prefix + passage, media_type="text/plain")))["changes"][0]["artifact_id"]
    legacy = create(dict(op="create_object", local_ref="note", kind="note",
                         title="Legacy unclassified Note", description="Legacy Note with no saved classification.",
                         body="Legacy body stays readable.", fields={}))["local_refs"]["note"]
    old_excerpt = create(dict(
        op="create_object", local_ref="note", kind="note", title="Legacy attributed Excerpt",
        description="A passage from Synthetic Author.", body=passage,
        fields=dict(intent="excerpt", source_artifact_id=artifact,
                    source_locator=dict(kind="text_offset", start=len(prefix), end=len(prefix + passage))),
    ))["local_refs"]["note"]
    create(dict(op="create_connection", from_id=old_excerpt, from_revision=1, to_id=source, to_revision=2,
                kind="derived_from", explanation="The Source contains the original passage."))
    return dict(source=source, artifact=artifact, passage=passage, start=len(prefix), legacy=legacy, old_excerpt=old_excerpt)
