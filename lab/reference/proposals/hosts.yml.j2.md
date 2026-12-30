# The lines to add to `hosts.yml.j2`

A draft for the Supervision pack's template, `templates/hosts.yml.j2`: [proposal 6](../README.md#6-the-api-says-which-group-gives-each-setting-a-supervision-pack-pr) says what they are for. The template notes the source of each setting in the loop that merges them. Nothing that it writes today changes.

- Before `hosts:`, a namespace for the members of each group:

  ```jinja
  {% set members = namespace(data={}) %}
  ```

- Four more entries in the host's namespace (`ns`):

  ```jinja
  groups=[], probe_sources={}, action_sources={},
  drift_source={'value': false, 'group': none, 'overrides': []},
  ssh_source={'value': bluebanquise_supervision_ssh_username, 'group': none, 'overrides': []}
  ```

- In the loop over the groups, after `ns.found = true`:

  ```jinja
  {% set ns.groups = ns.groups + [group_name] %}
  {# For each setting: the value, the group that gives it and the values that lost #}
  {% for name, value in (group_checks['probes'] | default({}, true)).items() %}
    {% set old = ns.probe_sources[name] | default({'group': none, 'overrides': []}) %}
    {% set ns.probe_sources = ns.probe_sources | combine({name: {'value': value, 'group': group_name,
        'overrides': old.overrides + ([{'group': old.group, 'value': old.value}] if old.group else [])}}) %}
  {% endfor %}
  {% for name, value in (group_checks['actions'] | default({}, true)).items() %}
    {% set old = ns.action_sources[name] | default({'group': none, 'overrides': []}) %}
    {% set ns.action_sources = ns.action_sources | combine({name: {'value': value, 'group': group_name,
        'overrides': old.overrides + ([{'group': old.group, 'value': old.value}] if old.group else [])}}) %}
  {% endfor %}
  {% if group_checks['drift_check'] is defined %}
    {% set old = ns.drift_source %}
    {% set ns.drift_source = {'value': group_checks['drift_check'] | bool, 'group': group_name,
        'overrides': old.overrides + ([{'group': old.group, 'value': old.value}] if old.group else [])} %}
  {% endif %}
  {% if group_checks['ssh'] is defined and group_checks['ssh']['username'] is defined %}
    {% set old = ns.ssh_source %}
    {% set ns.ssh_source = {'value': group_checks['ssh']['username'], 'group': group_name,
        'overrides': old.overrides + ([{'group': old.group, 'value': old.value}] if old.group else [])} %}
  {% endif %}
  ```

- For a supervised host, just before `{{ host }}:` is written:

  ```jinja
  {% set host_data = host_data | combine({'groups': ns.groups, 'sources': {
      'probes': ns.probe_sources,
      'drift_check': ns.drift_source,
      'actions': ns.action_sources,
      'ssh_username': ns.ssh_source
  }}) %}
  {% for group_name in ns.groups %}
    {% set members.data = members.data | combine({group_name: members.data[group_name] | default([]) + [host]}) %}
  {% endfor %}
  ```

- At the end of the file, each group's own block. It is a list because `to_nice_yaml` sorts the keys of a mapping, and the order written is the merge order:

  ```jinja
  {% set blocks = namespace(list=[]) %}
  {% for group_name, group_checks in bluebanquise_supervision_checks.items() %}
    {% set blocks.list = blocks.list + [{
        'name': group_name,
        'hosts': members.data[group_name] | default([]),
        'probes': group_checks['probes'] | default({}, true),
        'drift_check': (group_checks['drift_check'] | bool) if group_checks['drift_check'] is defined else none,
        'actions': group_checks['actions'] | default({}, true),
        'ssh_username': (group_checks['ssh'] | default({}, true))['username'] | default(none)
    }] %}
  {% endfor %}
  groups:
  {{ blocks.list | to_nice_yaml(indent=2) | indent(2, true) }}
  ```
