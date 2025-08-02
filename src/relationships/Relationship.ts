import type { Repository } from '../core/Repository.js';
import type { ModelBase, QueryOptions } from '../types.js';

export interface RelationshipOptions {
  foreignKey: string;
  localKey?: string;
  through?: string;
  foreignKeyThrough?: string;
  localKeyThrough?: string;
}

export abstract class Relationship<T extends ModelBase, R extends ModelBase> {
  constructor(
    protected parent: Repository<T>,
    protected related: Repository<R>,
    protected options: RelationshipOptions
  ) {}

  abstract load(parentModel: T): Promise<R | R[] | null>;
  abstract associate(parentModel: T, relatedModel: R | R[]): Promise<void>;
  abstract dissociate(parentModel: T, relatedModel?: R | R[]): Promise<void>;
}

export class HasOne<T extends ModelBase, R extends ModelBase> extends Relationship<T, R> {
  async load(parentModel: T): Promise<R | null> {
    const localKey = this.options.localKey || 'id';
    const parentValue = (parentModel as any)[localKey];
    
    const results = await this.related.findBy({
      [this.options.foreignKey]: parentValue
    } as Partial<R>);
    
    return results[0] || null;
  }

  async associate(parentModel: T, relatedModel: R): Promise<void> {
    const localKey = this.options.localKey || 'id';
    const parentValue = (parentModel as any)[localKey];
    
    await this.related.update((relatedModel as any).id, {
      [this.options.foreignKey]: parentValue
    } as any);
  }

  async dissociate(parentModel: T): Promise<void> {
    const localKey = this.options.localKey || 'id';
    const parentValue = (parentModel as any)[localKey];
    
    const related = await this.load(parentModel);
    if (related) {
      await this.related.update((related as any).id, {
        [this.options.foreignKey]: null
      } as any);
    }
  }
}

export class HasMany<T extends ModelBase, R extends ModelBase> extends Relationship<T, R> {
  async load(parentModel: T): Promise<R[]> {
    const localKey = this.options.localKey || 'id';
    const parentValue = (parentModel as any)[localKey];
    
    return await this.related.findBy({
      [this.options.foreignKey]: parentValue
    } as Partial<R>);
  }

  async associate(parentModel: T, relatedModels: R[]): Promise<void> {
    const localKey = this.options.localKey || 'id';
    const parentValue = (parentModel as any)[localKey];
    
    for (const relatedModel of relatedModels) {
      await this.related.update((relatedModel as any).id, {
        [this.options.foreignKey]: parentValue
      } as any);
    }
  }

  async dissociate(parentModel: T, relatedModels?: R[]): Promise<void> {
    if (relatedModels) {
      // Dissociate specific models
      for (const relatedModel of relatedModels) {
        await this.related.update((relatedModel as any).id, {
          [this.options.foreignKey]: null
        } as any);
      }
    } else {
      // Dissociate all related models
      const allRelated = await this.load(parentModel);
      await this.dissociate(parentModel, allRelated);
    }
  }

  async add(parentModel: T, relatedModel: R): Promise<void> {
    await this.associate(parentModel, [relatedModel]);
  }

  async remove(parentModel: T, relatedModel: R): Promise<void> {
    await this.dissociate(parentModel, [relatedModel]);
  }
}

export class BelongsTo<T extends ModelBase, R extends ModelBase> extends Relationship<T, R> {
  async load(parentModel: T): Promise<R | null> {
    const foreignValue = (parentModel as any)[this.options.foreignKey];
    if (!foreignValue) return null;
    
    const localKey = this.options.localKey || 'id';
    const results = await this.related.findBy({
      [localKey]: foreignValue
    } as Partial<R>);
    
    return results[0] || null;
  }

  async associate(parentModel: T, relatedModel: R): Promise<void> {
    const localKey = this.options.localKey || 'id';
    const relatedValue = (relatedModel as any)[localKey];
    
    // This would typically be done through the parent repository
    // For now, we'll update the parent model directly
    (parentModel as any)[this.options.foreignKey] = relatedValue;
  }

  async dissociate(parentModel: T): Promise<void> {
    (parentModel as any)[this.options.foreignKey] = null;
  }
}

export class BelongsToMany<T extends ModelBase, R extends ModelBase> extends Relationship<T, R> {
  async load(parentModel: T): Promise<R[]> {
    if (!this.options.through) {
      throw new Error('BelongsToMany relationship requires a "through" table');
    }

    // This is a simplified implementation
    // In practice, you'd need to query the pivot table and join with the related table
    const localKey = this.options.localKey || 'id';
    const parentValue = (parentModel as any)[localKey];
    
    // For now, return empty array - full implementation would require JOIN support
    console.warn('BelongsToMany.load() not fully implemented - requires JOIN support');
    return [];
  }

  async associate(parentModel: T, relatedModels: R[]): Promise<void> {
    if (!this.options.through) {
      throw new Error('BelongsToMany relationship requires a "through" table');
    }

    // This would create records in the pivot table
    console.warn('BelongsToMany.associate() not fully implemented');
  }

  async dissociate(parentModel: T, relatedModels?: R[]): Promise<void> {
    if (!this.options.through) {
      throw new Error('BelongsToMany relationship requires a "through" table');
    }

    // This would delete records from the pivot table
    console.warn('BelongsToMany.dissociate() not fully implemented');
  }

  async sync(parentModel: T, relatedModelIds: (string | number)[]): Promise<void> {
    // Remove all existing associations and create new ones
    await this.dissociate(parentModel);
    
    // Find related models and associate them
    const relatedModels: R[] = [];
    for (const id of relatedModelIds) {
      const model = await this.related.findOne(id);
      if (model) {
        relatedModels.push(model);
      }
    }
    
    await this.associate(parentModel, relatedModels);
  }
}

// Helper class for defining relationships on models
export class RelationshipManager<T extends ModelBase> {
  private relationships: Map<string, Relationship<T, any>> = new Map();

  constructor(private repository: Repository<T>) {}

  hasOne<R extends ModelBase>(
    name: string,
    related: Repository<R>,
    options: RelationshipOptions
  ): HasOne<T, R> {
    const relationship = new HasOne(this.repository, related, options);
    this.relationships.set(name, relationship);
    return relationship;
  }

  hasMany<R extends ModelBase>(
    name: string,
    related: Repository<R>,
    options: RelationshipOptions
  ): HasMany<T, R> {
    const relationship = new HasMany(this.repository, related, options);
    this.relationships.set(name, relationship);
    return relationship;
  }

  belongsTo<R extends ModelBase>(
    name: string,
    related: Repository<R>,
    options: RelationshipOptions
  ): BelongsTo<T, R> {
    const relationship = new BelongsTo(this.repository, related, options);
    this.relationships.set(name, relationship);
    return relationship;
  }

  belongsToMany<R extends ModelBase>(
    name: string,
    related: Repository<R>,
    options: RelationshipOptions & { through: string }
  ): BelongsToMany<T, R> {
    const relationship = new BelongsToMany(this.repository, related, options);
    this.relationships.set(name, relationship);
    return relationship;
  }

  get(name: string): Relationship<T, any> | undefined {
    return this.relationships.get(name);
  }

  async load(model: T, relationshipName: string): Promise<any> {
    const relationship = this.relationships.get(relationshipName);
    if (!relationship) {
      throw new Error(`Relationship '${relationshipName}' not found`);
    }
    
    return await relationship.load(model);
  }

  async loadWith(model: T, relationshipNames: string[]): Promise<T & Record<string, any>> {
    const result = { ...model } as any;
    
    for (const name of relationshipNames) {
      result[name] = await this.load(model, name);
    }
    
    return result;
  }
}