from backend.db import connect_args, database_url


def test_managed_mysql_dsn_is_normalized_for_pymysql():
    raw = 'mysql://u:p%40ss@gw.example.tidbcloud.com:4000/app?ssl={"rejectUnauthorized":true}'
    url = database_url(raw)
    assert url.startswith("mysql+pymysql://u:p%40ss@gw.example.tidbcloud.com:4000/app")
    assert "ssl" not in url
    assert "ca" in connect_args(raw)["ssl"]


def test_local_mysql_and_sqlite_are_left_alone():
    assert database_url("sqlite:///./gonogo.db") == "sqlite:///./gonogo.db"
    assert "ssl" not in connect_args("mysql://root@localhost:3306/app")


def test_fingerprint_survives_mysql_json_number_normalisation():
    from backend.db import digest

    flagsmith = {"rollout_percentage": 52.0, "options": [{"percentage_allocation": 50.0}], "on": True}
    after_mysql_roundtrip = {"rollout_percentage": 52, "options": [{"percentage_allocation": 50}], "on": True}
    assert digest(flagsmith) == digest(after_mysql_roundtrip)
    assert digest({"x": 0.5}) != digest({"x": 0})
    assert digest({"flag": True}) != digest({"flag": 1})
