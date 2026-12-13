import bpy
import re

# Mapping from old bone names to Mixamo standard bone names
BONE_NAME_MAP = {
    "mixamorig:LeftToe_End.001": "mixamorig:LeftToe_End",
    "rightForeArm": "mixamorig:RightForeArm",
    "rightSholder": "mixamorig:RightSholder",

}

import re

def extract_bone_name_from_data_path(data_path):
    """
    Extract bone name from data_path like 'pose.bones["hips"].location'
    Returns the bone name or None if not found.
    """
    # Match both double and single quotes
    match = re.search(r'pose\.bones\[["\']([^"\']+)["\']\]', data_path)
    if match:
        return match.group(1)
    return None


def extract_bone_name_from_data_path(data_path):
    """
    Extract bone name from data_path like 'pose.bones["hips"].location'
    Returns the bone name or None if not found.
    """
    # Match both double and single quotes
    match = re.search(r'pose\.bones\[["\']([^"\']+)["\']\]', data_path)
    if match:
        return match.group(1)
    return None


def get_action_fcurves(action):
    """
    Get all fcurves from an action, handling both legacy and new Action Slots API.
    Returns list of fcurves.
    """
    fcurves = []
    
    # New API: Action Slots (Blender 4.0+)
    if hasattr(action, 'slots') and action.slots:
        for slot in action.slots:
            # Slot can have a strip (NLA) or be a direct layer
            if hasattr(slot, 'strip') and slot.strip:
                # NLA strip - get fcurves from strip
                if hasattr(slot.strip, 'fcurves'):
                    fcurves.extend(slot.strip.fcurves)
            elif hasattr(slot, 'layer') and slot.layer:
                # Layer - get fcurves from layer
                if hasattr(slot.layer, 'fcurves'):
                    fcurves.extend(slot.layer.fcurves)
            elif hasattr(slot, 'fcurves'):
                # Direct fcurves on slot
                fcurves.extend(slot.fcurves)
    
    # Legacy API: direct fcurves on action
    if hasattr(action, 'fcurves') and action.fcurves:
        fcurves.extend(action.fcurves)
    
    # Also check layers attribute (another new API location)
    if hasattr(action, 'layers') and action.layers:
        for layer in action.layers:
            if hasattr(layer, 'fcurves'):
                fcurves.extend(layer.fcurves)
            # NEW: Check strips in layer (NLA strips contain the actual fcurves)
            if hasattr(layer, 'strips') and layer.strips:
                for strip in layer.strips:
                    if hasattr(strip, 'fcurves') and strip.fcurves:
                        fcurves.extend(strip.fcurves)
                    # Also check action on strip
                    if hasattr(strip, 'action') and strip.action:
                        if hasattr(strip.action, 'fcurves'):
                            fcurves.extend(strip.action.fcurves)
                    # NEW: Check channelbags (Blender 5+ ActionKeyframeStrip)
                    if hasattr(strip, 'channelbags') and strip.channelbags:
                        for bag in strip.channelbags:
                            if hasattr(bag, 'fcurves') and bag.fcurves:
                                fcurves.extend(bag.fcurves)
                    # Also check channelbag (singular)
                    if hasattr(strip, 'channelbag'):
                        bag = strip.channelbag
                        # channelbag might be a method, call it
                        if callable(bag):
                            try:
                                bag = bag()
                            except:
                                bag = None
                        if bag and hasattr(bag, 'fcurves') and bag.fcurves:
                            fcurves.extend(bag.fcurves)
    
    return fcurves


def rename_animation_channels():
    """
    Rename animation channel groups and update their fcurve data_paths
    to match Mixamo bone naming convention.
    Works with Blender 4.0+ (Action Slots, layers) and legacy API.
    Also handles ungrouped fcurves by extracting bone name from data_path.
    """
    renamed_count = 0
    skipped_count = 0
    errors = []

    print("=" * 60)
    print("Starting Mixamo bone rename for animation channels...")
    print("=" * 60)

    for action in bpy.data.actions:
        print(f"\nProcessing action: '{action.name}'")
        action_renamed = 0

        # Get fcurves from action (handles both legacy and new Action Slots API)
        fcurves = get_action_fcurves(action)
        
        if not fcurves:
            print(f"  ⚠ No fcurves found in action (checked slots, layers, legacy)")
            continue

        print(f"  Found {len(fcurves)} fcurves")

        # Build a mapping of group name -> group object from fcurves
        groups = {}
        ungrouped_fcurves = []  # fcurves without groups
        try:
            for fcurve in fcurves:
                if fcurve.group:
                    groups[fcurve.group.name] = fcurve.group
                else:
                    ungrouped_fcurves.append(fcurve)
        except Exception as e:
            print(f"  ⚠ Error reading fcurves: {e}")
            continue

        # --- Process grouped fcurves (existing logic) ---
        for old_name, group in groups.items():
            if old_name in BONE_NAME_MAP:
                new_name = BONE_NAME_MAP[old_name]

                try:
                    # Rename the group (this is the bone name in the action)
                    group.name = new_name

                    # Update all fcurves in this group to point to the new bone name
                    for fcurve in fcurves:
                        if fcurve.group and fcurve.group.name == new_name:
                            old_data_path = fcurve.data_path
                            # Replace the bone name in the data_path
                            # Data paths look like: 'pose.bones["hips"].location'
                            new_data_path = old_data_path.replace(
                                f'pose.bones["{old_name}"]',
                                f'pose.bones["{new_name}"]'
                            )
                            # Also handle single quotes
                            new_data_path = new_data_path.replace(
                                f"pose.bones['{old_name}']",
                                f"pose.bones['{new_name}']"
                            )

                            if new_data_path != old_data_path:
                                fcurve.data_path = new_data_path
                                print(f"  ✓ Updated fcurve: {old_data_path} → {new_data_path}")
                            else:
                                print(f"  ⚠ Data path unchanged (pattern not found): {old_data_path}")

                    print(f"  ✓ Renamed group: '{old_name}' → '{new_name}'")
                    action_renamed += 1
                    renamed_count += 1

                except Exception as e:
                    error_msg = f"  ✗ Error renaming '{old_name}': {str(e)}"
                    print(error_msg)
                    errors.append(error_msg)
            else:
                skipped_count += 1

        # --- Process UNGROUPED fcurves (NEW) ---
        # Extract bone name from data_path and rename directly
        for fcurve in ungrouped_fcurves:
            bone_name = extract_bone_name_from_data_path(fcurve.data_path)
            if bone_name and bone_name in BONE_NAME_MAP:
                new_name = BONE_NAME_MAP[bone_name]
                try:
                    old_data_path = fcurve.data_path
                    new_data_path = old_data_path.replace(
                        f'pose.bones["{bone_name}"]',
                        f'pose.bones["{new_name}"]'
                    )
                    new_data_path = new_data_path.replace(
                        f"pose.bones['{bone_name}']",
                        f"pose.bones['{new_name}']"
                    )

                    if new_data_path != old_data_path:
                        fcurve.data_path = new_data_path
                        print(f"  ✓ Updated ungrouped fcurve: {old_data_path} → {new_data_path}")
                        action_renamed += 1
                        renamed_count += 1
                    else:
                        print(f"  ⚠ Data path unchanged: {old_data_path}")

                except Exception as e:
                    error_msg = f"  ✗ Error renaming ungrouped '{bone_name}': {str(e)}"
                    print(error_msg)
                    errors.append(error_msg)
            elif bone_name:
                skipped_count += 1

        if action_renamed == 0:
            print(f"  No matching bone groups/fcurves found in this action")

    print("\n" + "=" * 60)
    print("SUMMARY")
    print("=" * 60)
    print(f"Groups/fcurves renamed: {renamed_count}")
    print(f"Skipped (no mapping): {skipped_count}")
    print(f"Errors: {len(errors)}")

    if errors:
        print("\nErrors encountered:")
        for err in errors:
            print(f"  {err}")

    print("\nDone! Remember to save your .blend file.")
    return renamed_count, errors


def verify_renames():
    """
    Verify that all expected bone names now exist in actions.
    Works with Blender 4.0+ (Action Slots, layers) and legacy API.
    Also checks ungrouped fcurves by extracting bone name from data_path.
    """
    print("\n" + "=" * 60)
    print("VERIFICATION")
    print("=" * 60)

    found_bones = set()
    missing_bones = set(BONE_NAME_MAP.values())

    for action in bpy.data.actions:
        # Get fcurves from action (handles both legacy and new Action Slots API)
        fcurves = get_action_fcurves(action)
        
        if not fcurves:
            continue

        # Build groups from fcurves
        groups = {}
        try:
            for fcurve in fcurves:
                if fcurve.group:
                    groups[fcurve.group.name] = fcurve.group
                else:
                    # Check ungrouped fcurves too
                    bone_name = extract_bone_name_from_data_path(fcurve.data_path)
                    if bone_name and bone_name in BONE_NAME_MAP.values():
                        found_bones.add(bone_name)
                        missing_bones.discard(bone_name)
        except Exception as e:
            print(f"  ⚠ Error reading fcurves for '{action.name}': {e}")
            continue

        for group_name in groups:
            if group_name in BONE_NAME_MAP.values():
                found_bones.add(group_name)
                missing_bones.discard(group_name)

    print(f"Expected Mixamo bones: {len(BONE_NAME_MAP)}")
    print(f"Found in actions: {len(found_bones)}")
    print(f"Missing: {len(missing_bones)}")

    if missing_bones:
        print("\nMissing bones (not found in any action):")
        for bone in sorted(missing_bones):
            print(f"  - {bone}")
    else:
        print("\n✓ All expected Mixamo bones found in actions!")

    return len(missing_bones) == 0


def create_backup_action_names():
    """
    Create a backup of original action names by prefixing with 'BACKUP_'.
    Useful if you need to revert.
    """
    print("\nCreating backup of original actions...")
    for action in bpy.data.actions:
        if not action.name.startswith("BACKUP_"):
            # Create a copy with backup prefix
            backup = action.copy()
            backup.name = f"BACKUP_{action.name}"
            print(f"  Backed up: {action.name} → {backup.name}")


def list_all_action_groups():
    """
    Debug helper: List all groups found in all actions.
    Useful to see what bone names actually exist in your animations.
    """
    print("\n" + "=" * 60)
    print("DEBUG: All action groups found")
    print("=" * 60)

    for action in bpy.data.actions:
        groups = {}
        if hasattr(action, 'fcurves'):
            try:
                for fcurve in action.fcurves:
                    if fcurve.group:
                        groups[fcurve.group.name] = fcurve.group
            except Exception as e:
                print(f"\nAction: '{action.name}' (error reading fcurves: {e})")
                continue

        if groups:
            print(f"\nAction: '{action.name}' ({len(groups)} groups)")
            for name in sorted(groups.keys()):
                print(f"  - {name}")
        else:
            print(f"\nAction: '{action.name}' (no groups or no fcurves)")


def debug_action_structure():
    """
    Deep debug: Show full structure of all actions.
    Helps understand what attributes/actions contain.
    """
    print("\n" + "=" * 60)
    print("DEBUG: Full action structure")
    print("=" * 60)

    for action in bpy.data.actions:
        print(f"\n--- Action: '{action.name}' ---")
        print(f"  Type: {type(action)}")
        print(f"  ID: {action.id_data if hasattr(action, 'id_data') else 'N/A'}")
        print(f"  Users: {action.users}")
        print(f"  Use fake user: {action.use_fake_user}")

        # List all attributes
        attrs = [a for a in dir(action) if not a.startswith('_')]
        print(f"  Attributes: {attrs}")

        # Check for fcurves (legacy)
        if hasattr(action, 'fcurves'):
            print(f"  Has fcurves (legacy): Yes ({len(action.fcurves)} fcurves)")
        else:
            print(f"  Has fcurves (legacy): No")

        # Check for slots (new API) - DEEP DIVE
        if hasattr(action, 'slots') and action.slots:
            print(f"  Has slots: Yes ({len(action.slots)} slots)")
            for i, slot in enumerate(action.slots):
                print(f"    Slot[{i}]: {slot}")
                print(f"      Slot type: {type(slot)}")
                print(f"      Slot name: {slot.name if hasattr(slot, 'name') else 'N/A'}")
                
                # List all slot attributes
                slot_attrs = [a for a in dir(slot) if not a.startswith('_')]
                print(f"      Slot attrs: {slot_attrs}")
                
                # Check common slot properties
                for attr in ['action', 'strip', 'layer', 'fcurves', 'strips', 'tracks', 'channels']:
                    if hasattr(slot, attr):
                        val = getattr(slot, attr)
                        print(f"      Slot.{attr}: {val} (type: {type(val)})")
                        if val and hasattr(val, 'fcurves'):
                            print(f"        -> fcurves: {len(val.fcurves)}")
        else:
            print(f"  Has slots: No")

        # Check for layers (new API) - DEEP DIVE
        if hasattr(action, 'layers') and action.layers:
            print(f"  Has layers: Yes ({len(action.layers)} layers)")
            for i, layer in enumerate(action.layers):
                print(f"    Layer[{i}]: {layer}")
                print(f"      Layer type: {type(layer)}")
                print(f"      Layer name: {layer.name if hasattr(layer, 'name') else 'N/A'}")
                
                # List all layer attributes
                layer_attrs = [a for a in dir(layer) if not a.startswith('_')]
                print(f"      Layer attrs: {layer_attrs}")
                
                # Check common layer properties
                for attr in ['action', 'fcurves', 'strips', 'tracks', 'channels', 'strip']:
                    if hasattr(layer, attr):
                        val = getattr(layer, attr)
                        print(f"      Layer.{attr}: {val} (type: {type(val)})")
                        if val and hasattr(val, 'fcurves'):
                            print(f"        -> fcurves: {len(val.fcurves)}")
                
                # DEEPER: Check strips in layer
                if hasattr(layer, 'strips') and layer.strips:
                    print(f"      Layer.strips count: {len(layer.strips)}")
                    for j, strip in enumerate(layer.strips):
                        print(f"        Strip[{j}]: {strip}")
                        print(f"          Strip type: {type(strip)}")
                        strip_attrs = [a for a in dir(strip) if not a.startswith('_')]
                        print(f"          Strip attrs: {strip_attrs}")
                        for sattr in ['action', 'fcurves', 'name', 'frame_start', 'frame_end', 'channelbag', 'channelbags']:
                            if hasattr(strip, sattr):
                                sval = getattr(strip, sattr)
                                print(f"          Strip.{sattr}: {sval} (type: {type(sval)})")
                                if sval and hasattr(sval, 'fcurves'):
                                    print(f"            -> fcurves: {len(sval.fcurves)}")
                                    for k, fc in enumerate(sval.fcurves):
                                        print(f"              [{k}] data_path='{fc.data_path}', group='{fc.group.name if fc.group else 'None'}'")
                        
                        # Check channelbag/channelbags
                        for bag_attr in ['channelbag', 'channelbags']:
                            if hasattr(strip, bag_attr):
                                bag = getattr(strip, bag_attr)
                                print(f"          Strip.{bag_attr}: {bag} (type: {type(bag)})")
                                if bag:
                                    if hasattr(bag, '__iter__'):
                                        try:
                                            for k, item in enumerate(bag):
                                                print(f"            [{k}] {item} (type: {type(item)})")
                                                if hasattr(item, 'fcurves'):
                                                    print(f"              -> fcurves: {len(item.fcurves)}")
                                                    for m, fc in enumerate(item.fcurves):
                                                        print(f"                [{m}] data_path='{fc.data_path}', group='{fc.group.name if fc.group else 'None'}'")
                                        except:
                                            pass
                                    elif hasattr(bag, 'fcurves'):
                                        print(f"            -> fcurves: {len(bag.fcurves)}")
                                        for k, fc in enumerate(bag.fcurves):
                                            print(f"              [{k}] data_path='{fc.data_path}', group='{fc.group.name if fc.group else 'None'}'")
        else:
            print(f"  Has layers: No")

        # Get all fcurves using helper
        fcurves = get_action_fcurves(action)
        print(f"  Total fcurves (all sources): {len(fcurves)}")
        
        grouped = 0
        ungrouped = 0
        for i, fc in enumerate(fcurves):
            group_name = fc.group.name if fc.group else 'None (ungrouped)'
            if fc.group:
                grouped += 1
            else:
                ungrouped += 1
                bone = extract_bone_name_from_data_path(fc.data_path)
                print(f"    [{i}] data_path='{fc.data_path}', group='{group_name}', bone='{bone}'")
            if i >= 10 and fc.group:  # Show first 10 grouped, all ungrouped
                if grouped == 11:
                    print(f"    ... ({grouped - 1} more grouped fcurves)")
        print(f"    Summary: {grouped} grouped, {ungrouped} ungrouped fcurves")

        # Check for groups (legacy)
        if hasattr(action, 'groups'):
            print(f"  Has groups (legacy): Yes ({len(action.groups)} groups)")
            for g in action.groups:
                print(f"    - {g.name} ({len(g.channels)} channels)")
        else:
            print(f"  Has groups (legacy): No")

        # Check for slot (NLA)
        if hasattr(action, 'slot'):
            print(f"  Slot: {action.slot}")


if __name__ == "__main__":
    # Uncomment the next line if you want to create backups first
    # create_backup_action_names()

    # Uncomment the next line to debug: see all groups in all actions
    # list_all_action_groups()

    # Uncomment the next line for deep debug of action structure
    # debug_action_structure()  # ← RUN THIS FIRST

    # Run the rename
    renamed, errors = rename_animation_channels()

    # Verify results
    success = verify_renames()

    if success and not errors:
        print("\n✅ All done successfully!")
    else:
        print("\n⚠ Completed with issues. Check output above.")